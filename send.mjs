// Dijalankan GitHub Actions tiap beberapa menit:
// baca data semua pengguna di Firestore -> kirim notifikasi push ke HP/laptop yang sudah mengaktifkan notifikasi.

import admin from "firebase-admin";
import webpush from "web-push";
import { parse, dueReminders } from "./logic.mjs";

const need = ["FIREBASE_SERVICE_ACCOUNT", "VAPID_PUBLIC", "VAPID_PRIVATE"];
for (const name of need) {
    if (!process.env[name]) {
        console.error("Rahasia (Secret) belum diisi: " + name);
        process.exit(1);
    }
}

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();

webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC,
    process.env.VAPID_PRIVATE
);

const nowMs = Date.now();
let users = 0, sent = 0, removed = 0;

const refs = await db.collection("users").listDocuments();

for (const ref of refs) {
    const snap = await ref.collection("kv").get();
    const kv = {};
    const devices = [];

    snap.forEach(d => {
        if (d.id.startsWith("pushSub_")) {
            const v = parse(d.data().value, null);
            if (v && v.sub && v.sub.endpoint) devices.push({ id: d.id, sub: v.sub, tz: v.tz });
        } else {
            kv[d.id] = d.data().value;
        }
    });

    if (!devices.length) continue;
    users++;

    const profile = parse(kv.userProfile, {});
    const state = parse(kv.pushState, {});

    const list = dueReminders({
        tasks: parse(kv.tasks, []),
        log: parse(kv.reminderLog, []),
        snooze: parse(kv.reminderSnooze, {}),
        model: parse(kv.reminderModel, {}),
        state: state,
        lang: profile.language,
        tz: devices[0].tz
    }, nowMs);

    for (const item of list) {
        let delivered = false;

        for (const device of devices) {
            try {
                await webpush.sendNotification(device.sub, JSON.stringify(item), { TTL: 6 * 3600, urgency: "high" });
                delivered = true;
            } catch (error) {
                if (error.statusCode === 404 || error.statusCode === 410) {
                    await ref.collection("kv").doc(device.id).delete();   // perangkat sudah tidak berlangganan
                    removed++;
                } else {
                    console.warn("Gagal kirim:", error.statusCode || error.message);
                }
            }
        }

        if (delivered) {
            state[item.taskId] = nowMs;
            sent++;
        }
    }

    if (list.length) {
        await ref.collection("kv").doc("pushState").set({ value: JSON.stringify(state), updatedAt: nowMs });
    }
}

console.log("Selesai. Pengguna dengan notifikasi aktif: " + users + ", terkirim: " + sent + ", perangkat dibuang: " + removed);
