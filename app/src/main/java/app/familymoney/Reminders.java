package app.familymoney;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/** Bill and daily reminders. One alarm is set for the next due item; each time it fires, the following one is set. */
public class Reminders extends BroadcastReceiver {
    private static final String TICK = "app.familymoney.TICK";
    private static final long HOUR = 3600000L;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("r", 0); }

    static void store(Context c, String json) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putString("s", json);
        if (!p.contains("last")) e.putLong("last", System.currentTimeMillis());
        e.commit();
        schedule(c);
    }

    private static JSONObject read(Context c) {
        try { return new JSONObject(prefs(c).getString("s", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    /** The daily reminder time on the given day offset, or 0 when it is off. */
    private static long daily(JSONObject j, int days) {
        String[] t = j.optString("daily", "").split(":");
        if (t.length != 2) return 0;
        try {
            Calendar k = Calendar.getInstance();
            k.set(Calendar.HOUR_OF_DAY, Integer.parseInt(t[0]));
            k.set(Calendar.MINUTE, Integer.parseInt(t[1]));
            k.set(Calendar.SECOND, 0);
            k.set(Calendar.MILLISECOND, 0);
            k.add(Calendar.DAY_OF_YEAR, days);
            return k.getTimeInMillis();
        } catch (NumberFormatException e) { return 0; }
    }

    private static void schedule(Context c) {
        JSONObject j = read(c);
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        for (int d = 0; d < 2; d++) { long t = daily(j, d); if (t > now) { next = t; break; } }
        JSONArray l = j.optJSONArray("list");
        for (int i = 0; l != null && i < l.length(); i++) { JSONObject x = l.optJSONObject(i); long t = x == null ? 0 : x.optLong("at"); if (t > now) next = Math.min(next, t); }
        AlarmManager m = c.getSystemService(AlarmManager.class);
        PendingIntent p = PendingIntent.getBroadcast(c, 1, new Intent(c, Reminders.class).setAction(TICK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (m == null) return;
        m.cancel(p);
        if (next != Long.MAX_VALUE) m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, p);
    }

    @Override
    public void onReceive(Context c, Intent in) {
        JSONObject j = read(c);
        long now = System.currentTimeMillis(), last = Math.min(now, prefs(c).getLong("last", now));
        JSONArray l = j.optJSONArray("list");
        for (int i = 0; l != null && i < l.length(); i++) {
            JSONObject x = l.optJSONObject(i);
            if (x != null && x.optLong("at") > last && x.optLong("at") <= now) show(c, x.optString("title").hashCode() | 1, x.optString("title"), x.optString("text"), "");
        }
        long d = daily(j, 0);
        if (d > last && d <= now && now - d < 3 * HOUR) show(c, 2, j.optString("dt"), j.optString("dx"), "e");
        prefs(c).edit().putLong("last", now).commit();
        schedule(c);
    }

    private static void show(Context c, int id, String title, String text, String go) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        if (m == null) return;
        m.createNotificationChannel(new NotificationChannel("rem", c.getString(R.string.reminders), NotificationManager.IMPORTANCE_DEFAULT));
        Notification n = new Notification.Builder(c, "rem").setSmallIcon(R.drawable.ic_note).setColor(0xffc8371e).setContentTitle(title).setContentText(text)
            .setAutoCancel(true).setContentIntent(QuickWidget.open(c, go, go.isEmpty() ? 20 : 21)).build();
        try { m.notify(id, n); } catch (SecurityException ignored) { }
    }
}
