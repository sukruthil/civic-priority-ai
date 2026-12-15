(() => {
  const config = window.CIVIC_SUPABASE_CONFIG || {};
  const clientFactory = window.supabase?.createClient;
  const client = config.url && config.anonKey && clientFactory
    ? clientFactory(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })
    : null;
  const bucket = "complaint-photos";

  function requireClient() {
    if (!client) throw new Error("Cloud database is not configured. Add the Supabase URL and anon key in the deployment settings.");
    return client;
  }

  function extensionFor(file) {
    return ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" })[file.type];
  }

  async function uploadPhoto(userId, complaintId, label, file) {
    const extension = extensionFor(file);
    if (!extension || file.size === 0 || file.size > 5 * 1024 * 1024) {
      throw new Error("Photo must be JPG, PNG, or WebP and no larger than 5 MB.");
    }
    const path = `${userId}/${complaintId}/${label}.${extension}`;
    const { error } = await requireClient().storage.from(bucket).upload(path, file, {
      contentType: file.type,
      upsert: false
    });
    if (error) throw error;
    return path;
  }

  async function signComplaintPhotoPaths(rows) {
    const client = requireClient();
    return Promise.all(rows.map(async (row) => {
      const paths = [row.photo_path, row.before_photo_path, row.resolution_photo_path].filter(Boolean);
      const signed = await Promise.all(paths.map(async (path) => {
        const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 3600);
        if (error) throw error;
        return [path, data.signedUrl];
      }));
      const urls = Object.fromEntries(signed);
      return {
        ...row,
        photo: row.photo_path ? urls[row.photo_path] : null,
        beforePhoto: row.before_photo_path ? urls[row.before_photo_path] : null,
        resolutionPhoto: row.resolution_photo_path ? urls[row.resolution_photo_path] : null,
        title: (row.description || "").length > 52 ? `${row.description.slice(0, 49)}...` : row.description,
        complaintId: row.complaint_id,
        area: row.reported_address || "GPS location",
        score: row.priority_score,
        status: row.status,
        priority: row.priority_label,
        resolved: row.status === "Resolved",
        progress: ({ Submitted: 10, "Under Verification": 20, Verified: 35, Assigned: 50, "Work in Progress": 75, Resolved: 100, Reopened: 40 })[row.status] || 10,
        detail: row.resolution_details || row.department || "Awaiting authority review",
        confirmations: row.duplicate_count || 1,
        category: row.category,
        location: row.reported_address,
        latitude: row.gps_latitude,
        longitude: row.gps_longitude,
        locationCapturedAt: row.location_captured_at,
        priorityReasons: row.ai_priority_reasons || [],
        duplicateOf: row.duplicate_of,
        department: row.department,
        worker: row.assigned_worker,
        deadline: row.deadline,
        description: row.description,
        emergency: row.emergency,
        anonymous: row.anonymous,
        archivedAt: row.archived_at,
        icon: ({
          Pothole: "⌁",
          "Garbage accumulation": "♲",
          Drainage: "≈",
          "Water leakage": "◉",
          "Damaged streetlight": "☼",
          "Public infrastructure": "▦"
        })[row.category] || "◎",
        age: row.created_at ? (() => {
          const minutes = Math.max(0, Math.floor((Date.now() - new Date(row.created_at).getTime()) / 60000));
          return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
        })() : ""
      };
    }));
  }

  window.civicBackend = {
    configured: Boolean(client),
    auth: {
      signIn: async (email, password) => {
        const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
        if (error) throw error;
        return data.user;
      },
      signUp: async ({ email, password, fullName, phone }) => {
        const { data, error } = await requireClient().auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName, phone } }
        });
        if (error) throw error;
        return data;
      },
      signOut: async () => {
        const { error } = await requireClient().auth.signOut();
        if (error) throw error;
      },
      getUser: async () => {
        const { data, error } = await requireClient().auth.getUser();
        if (error) throw error;
        return data.user;
      },
      onChange: (callback) => requireClient().auth.onAuthStateChange(callback)
    },
    getProfile: async (userId) => {
      const { data, error } = await requireClient().from("profiles")
        .select("user_id, full_name, role, department").eq("user_id", userId).single();
      if (error) throw error;
      return data;
    },
    listWorkforce: async () => {
      const { data, error } = await requireClient().from("profiles")
        .select("user_id, full_name, role, department")
        .in("role", ["authority", "owner"])
        .order("full_name", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    listComplaints: async (role) => {
      const client = requireClient();
      const pageSize = 500;
      const data = [];
      for (let offset = 0; ; offset += pageSize) {
        const { data: page, error } = await client.from("complaints")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        data.push(...(page || []));
        if (!page || page.length < pageSize) break;
      }
      const rows = role === "owner" ? data : data.filter((row) => row.archived_at === null);
      if (!rows.length) return [];
      const eventsByComplaint = new Map();
      for (let offset = 0; offset < rows.length; offset += 100) {
        const ids = rows.slice(offset, offset + 100).map((row) => row.id);
        const { data: events, error: eventError } = await client.from("complaint_events")
          .select("complaint_id, old_status, new_status, note, created_at")
          .in("complaint_id", ids)
          .order("created_at", { ascending: true });
        if (eventError) throw eventError;
        for (const event of events || []) {
          const history = eventsByComplaint.get(event.complaint_id) || [];
          history.push(event);
          eventsByComplaint.set(event.complaint_id, history);
        }
      }
      return signComplaintPhotoPaths(rows.map((row) => ({
        ...row,
        history: eventsByComplaint.get(row.id) || []
      })));
    },
    createComplaint: async (payload, photo) => {
      const client = requireClient();
      const user = await window.civicBackend.auth.getUser();
      const id = crypto.randomUUID();
      const photoPath = await uploadPhoto(user.id, id, "issue", photo);
      const { data, error } = await client.from("complaints").insert({
        id,
        citizen_id: user.id,
        citizen_name: payload.anonymous ? null : payload.citizenName,
        category: payload.category,
        description: payload.description,
        photo_path: photoPath,
        gps_latitude: payload.latitude,
        gps_longitude: payload.longitude,
        location_captured_at: payload.locationCapturedAt,
        reported_address: payload.address,
        severity: payload.severity,
        priority_score: payload.priorityScore,
        priority_label: payload.priorityLabel,
        department: payload.department,
        status: "Submitted",
        emergency: payload.emergency,
        anonymous: payload.anonymous,
        duplicate_count: 1
      }).select("*").single();
      if (error) {
        const { error: cleanupError } = await client.storage.from(bucket).remove([photoPath]);
        if (cleanupError) console.error("Could not remove the unreferenced issue photo.", cleanupError);
        throw error;
      }
      return data;
    },
    updateComplaint: async (id, payload) => {
      const client = requireClient();
      const user = await window.civicBackend.auth.getUser();
      const changes = {
        status: payload.status,
        reported_address: payload.address,
        department: payload.department || null,
        assigned_worker: payload.worker || null,
        deadline: payload.deadline || null,
        resolution_details: payload.resolutionDetails || null,
        location_verified: payload.locationVerified,
        updated_at: new Date().toISOString()
      };
      const uploaded = [];
      try {
        if (payload.beforePhoto) {
          changes.before_photo_path = await uploadPhoto(user.id, id, "before", payload.beforePhoto);
          uploaded.push(changes.before_photo_path);
        }
        if (payload.resolutionPhoto) {
          changes.resolution_photo_path = await uploadPhoto(user.id, id, "resolved", payload.resolutionPhoto);
          uploaded.push(changes.resolution_photo_path);
        }
        const { data, error } = await client.from("complaints").update(changes).eq("id", id).select("*").single();
        if (error) throw error;
        return data;
      } catch (error) {
        if (uploaded.length) {
          const { error: cleanupError } = await client.storage.from(bucket).remove(uploaded);
          if (cleanupError) console.error("Could not remove unreferenced resolution photos.", cleanupError);
        }
        throw error;
      }
    },
    archiveComplaint: async (id, archived = true) => {
      const { error } = await requireClient().from("complaints")
        .update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id);
      if (error) throw error;
    },
    supportComplaint: async (id) => {
      const { data, error } = await requireClient().rpc("support_civic_complaint", {
        target_complaint: id
      });
      if (error) throw error;
      return data;
    },
    reopenComplaint: async (id, note) => {
      const { error } = await requireClient().rpc("reopen_civic_complaint", {
        target_complaint: id,
        reopen_note: note || null
      });
      if (error) throw error;
    },
    submitFeedback: async (id, rating) => {
      const user = await window.civicBackend.auth.getUser();
      const { error } = await requireClient().from("complaint_feedback").upsert({
        complaint_id: id,
        citizen_id: user.id,
        rating
      }, { onConflict: "complaint_id,citizen_id" });
      if (error) throw error;
    },
    nearbyComplaints: async (latitude, longitude, radiusKm = 5) => {
      const { data, error } = await requireClient().rpc("nearby_civic_complaints", {
        center_latitude: latitude,
        center_longitude: longitude,
        radius_km: radiusKm
      });
      if (error) throw error;
      return data || [];
    },
    deleteComplaint: async (id) => {
      const client = requireClient();
      const { data, error: readError } = await client.from("complaints")
        .select("photo_path,before_photo_path,resolution_photo_path").eq("id", id).single();
      if (readError) throw readError;
      const paths = [data.photo_path, data.before_photo_path, data.resolution_photo_path].filter(Boolean);
      if (paths.length) {
        const { error: storageError } = await client.storage.from(bucket).remove(paths);
        if (storageError) throw storageError;
      }
      const { error } = await client.from("complaints").delete().eq("id", id);
      if (error) throw error;
    },
    listHistory: async (id) => {
      const { data, error } = await requireClient().from("complaint_events")
        .select("id, old_status, new_status, note, created_at").eq("complaint_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    listNotifications: async () => {
      const { data, error } = await requireClient().from("civic_notifications")
        .select("id, complaint_id, title, message, created_at, read_at")
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data || [];
    },
    markNotificationsRead: async (ids) => {
      if (!ids.length) return;
      const { error } = await requireClient().from("civic_notifications")
        .update({ read_at: new Date().toISOString() }).in("id", ids);
      if (error) throw error;
    },
    subscribe: (role, callback) => {
      const client = requireClient();
      const user = window.civicBackend.user;
      let channel = client.channel(`complaints-${user.id}`);
      if (role !== "owner" && role !== "authority") {
        channel = channel.on("postgres_changes", {
          event: "*", schema: "public", table: "complaints", filter: `citizen_id=eq.${user.id}`
        }, callback);
      } else {
        channel = channel.on("postgres_changes", {
          event: "*", schema: "public", table: "complaints"
        }, callback);
      }
      channel = channel.on("postgres_changes", {
        event: "INSERT", schema: "public", table: "civic_notifications",
        filter: `user_id=eq.${user.id}`
      }, callback);
      channel.subscribe();
      return () => client.removeChannel(channel);
    },
    client,
    user: null,
    profile: null
  };
})();
