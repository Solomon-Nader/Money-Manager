package app.familymoney;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** Home screen widget: this month's totals, and one tap to record an expense or income. */
public class QuickWidget extends AppWidgetProvider {
    static void store(Context c, String json) {
        c.getSharedPreferences("w", 0).edit().putString("s", json).apply();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        int[] ids = m.getAppWidgetIds(new ComponentName(c, QuickWidget.class));
        if (ids.length > 0) draw(c, m, ids, json);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { draw(c, m, ids, c.getSharedPreferences("w", 0).getString("s", "{}")); }

    static PendingIntent open(Context c, String go, int code) {
        Intent i = new Intent(c, MainActivity.class).setAction("app.familymoney.OPEN" + code).putExtra("go", go).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void draw(Context c, AppWidgetManager m, int[] ids, String json) {
        JSONObject j;
        try { j = new JSONObject(json); } catch (Exception e) { j = new JSONObject(); }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.month, j.optString("m", c.getString(R.string.app_name)));
        v.setTextViewText(R.id.spent, j.optString("e", "0"));
        v.setTextViewText(R.id.spent_l, j.optString("le", c.getString(R.string.expense)));
        v.setTextViewText(R.id.got, j.optString("li", c.getString(R.string.income)) + "  " + j.optString("i", "0"));
        v.setOnClickPendingIntent(R.id.root, open(c, "", 10));
        v.setOnClickPendingIntent(R.id.add_e, open(c, "e", 11));
        v.setOnClickPendingIntent(R.id.add_i, open(c, "i", 12));
        m.updateAppWidget(ids, v);
    }
}
