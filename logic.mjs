// Menentukan tugas mana yang harus diingatkan SEKARANG (tanpa akses database, mudah dites).

export const COLD_RESPONSES = 9999;   // jawaban sebelum AI memakai jam favorit pengguna
export const COLD_EVERY_H = 2;     // fase awal: tiap 2 jam
export const COLD_FROM = 0;        // fase awal: tidak sebelum jam 08:00
export const COLD_TO = 22;         // fase awal: tidak setelah jam 22:00
export const WITHIN_DAYS = 7;      // mulai mengingatkan 7 hari sebelum deadline
export const MAX_PER_RUN = 3;      // maksimal pengingat per pengguna tiap pengecekan

export function parse(text, fallback) {
    try {
        const v = JSON.parse(text);
        return v === null || v === undefined ? fallback : v;
    } catch (error) {
        return fallback;
    }
}

// Tanggal "YYYY-MM-DD" dan jam desimal di zona waktu pengguna
export function partsIn(timeZone, ms) {
    const f = new Intl.DateTimeFormat("en-CA", {
        timeZone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    const o = {};
    f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
    return { date: o.year + "-" + o.month + "-" + o.day, hour: Number(o.hour) + Number(o.minute) / 60 };
}

export function daysBetween(dateStr, todayStr) {
    const a = dateStr.split("-").map(Number);
    const b = todayStr.split("-").map(Number);
    return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
}

export function whenText(task, d, lang) {
    let text;
    if (lang === "en") {
        if (d < 0) text = "is overdue by " + (-d) + " days";
        else if (d === 0) text = "is due today";
        else if (d === 1) text = "is due tomorrow";
        else text = "is due in " + d + " days";
        if (task.time) text += ", at " + task.time;
    } else {
        if (d < 0) text = "sudah lewat " + (-d) + " hari";
        else if (d === 0) text = "deadline-nya hari ini";
        else if (d === 1) text = "deadline-nya besok";
        else text = "deadline-nya " + d + " hari lagi";
        if (task.time) text += ", pukul " + task.time;
    }
    return text;
}

// data: { tasks, log, snooze, model, state, lang, tz }  ->  daftar pengingat yang harus dikirim
export function dueReminders(data, nowMs) {
    const tz = data.tz || "Asia/Jakarta";
    const lang = data.lang === "en" ? "en" : "id";
    const now = partsIn(tz, nowMs);
    const startOfToday = nowMs - now.hour * 3600000;
    const cold = (data.log || []).length < COLD_RESPONSES;
    const result = [];

    const tasks = (data.tasks || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));

    for (const task of tasks) {
        if (result.length >= MAX_PER_RUN) break;
        if (!task || task.done || !task.date) continue;

        const d = daysBetween(task.date, now.date);
        if (d > WITHIN_DAYS) continue;

        const snoozeUntil = (data.snooze || {})[task.id];
        if (snoozeUntil && snoozeUntil > nowMs) continue;

        const last = (data.state || {})[task.id] || 0;

        if (cold) {
            if (now.hour < COLD_FROM || now.hour >= COLD_TO) continue;
            if (nowMs - last < COLD_EVERY_H * 3600000 - 120000) continue;
        } else {
            let at = Number((data.model || {}).mu);
            if (!isFinite(at)) at = 19;
            at = Math.min(Math.max(at, 6), 23.5);

            if (d === 0 && task.time) {
                const p = String(task.time).split(":").map(Number);
                at = Math.min(at, Math.max(6, p[0] + p[1] / 60 - 1));
            }

            if (now.hour < at || now.hour > 23.5) continue;
            if (last >= startOfToday) continue;
        }

        result.push({
            taskId: task.id,
            shownHour: now.hour,
            lang,
            title: lang === "en" ? "Reminder" : "Pengingat",
            body: (lang === "en" ? 'Task "' + task.title + '" ' + whenText(task, d, lang) + ". Did you finish it?"
                : 'Tugas "' + task.title + '" ' + whenText(task, d, lang) + ". Sudah dikerjakan?")
        });
    }

    return result;
}
