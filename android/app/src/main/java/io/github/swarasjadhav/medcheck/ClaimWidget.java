package io.github.swarasjadhav.medcheck;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Home screen widget: the claim of the day and a "Search claims" button.
 * It reads /api/claim-of-the-day (no account, no AI) and keeps the last answer,
 * so it still shows a claim when the phone is offline.
 * Tapping the claim opens it in the app; tapping Search opens Fact Check.
 */
public class ClaimWidget extends AppWidgetProvider {
    private static final String PREFS = "medcheck_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        // Show the saved claim right away, then fetch today's in the background.
        render(context, manager, ids, load(context));
        final PendingResult result = goAsync();
        new Thread(() -> {
            try {
                JSONObject today = fetch(context.getString(R.string.widget_api_url));
                if (today != null) {
                    save(context, today);
                    render(context, manager, ids, today);
                }
            } finally {
                result.finish();
            }
        }).start();
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids, JSONObject claim) {
        for (int id : ids) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.claim_widget);
            String claimLink = "medcheck://check";
            if (claim != null) {
                String text = "“" + claim.optString("claim") + "”";
                String rating = claim.optString("label");
                if (!claim.isNull("ai")) rating = rating + " · " + claim.optString("ai");
                views.setTextViewText(R.id.widget_claim, text);
                views.setTextViewText(R.id.widget_rating, rating);
                views.setContentDescription(R.id.widget_claim, "Claim of the day: " + claim.optString("claim") + ". " + rating + ". Opens in MedCheck.");
                String appUrl = claim.optString("app_url");
                if (appUrl.startsWith("medcheck://claim/")) claimLink = appUrl;
            }
            views.setOnClickPendingIntent(R.id.widget_root, open(context, claimLink, id * 2));
            views.setOnClickPendingIntent(R.id.widget_search, open(context, "medcheck://check", id * 2 + 1));
            manager.updateAppWidget(id, views);
        }
    }

    private static PendingIntent open(Context context, String link, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(link), context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static JSONObject fetch(String address) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(address).openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            if (conn.getResponseCode() != 200) return null;
            StringBuilder body = new StringBuilder();
            try (BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = in.readLine()) != null && body.length() < 20000) body.append(line);
            }
            JSONObject json = new JSONObject(body.toString());
            return json.has("claim") ? json : null;
        } catch (Exception e) {
            return null; // offline or the site is down: keep showing the saved claim
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void save(Context context, JSONObject claim) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString("last", claim.toString()).apply();
    }

    private static JSONObject load(Context context) {
        String saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("last", null);
        if (saved == null) return null;
        try {
            return new JSONObject(saved);
        } catch (Exception e) {
            return null;
        }
    }
}
