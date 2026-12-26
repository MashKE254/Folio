package app.folio.notes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public class FolioWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_NEW_NOTE = "app.folio.notes.ACTION_NEW_NOTE";
    public static final String ACTION_CLIP_INBOX = "app.folio.notes.ACTION_CLIP_INBOX";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.folio_widget);

            views.setOnClickPendingIntent(
                R.id.widget_brand,
                makePendingIntent(context, Intent.ACTION_MAIN, 100)
            );
            views.setOnClickPendingIntent(
                R.id.widget_new_note,
                makePendingIntent(context, ACTION_NEW_NOTE, 101)
            );
            views.setOnClickPendingIntent(
                R.id.widget_clip_inbox,
                makePendingIntent(context, ACTION_CLIP_INBOX, 102)
            );

            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }

    private PendingIntent makePendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
