package app.folio.notes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

public class FolioNotesWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "folio_widget_data";
    public static final String KEY_PAYLOAD = "payload_json";
    public static final String KEY_PENDING_TOGGLES = "pending_task_toggles";

    public static final String ACTION_OPEN_NOTE = "app.folio.notes.ACTION_OPEN_NOTE";
    public static final String ACTION_OPEN_CLIPBOARD = "app.folio.notes.ACTION_OPEN_CLIPBOARD";
    public static final String ACTION_OPEN_TODOS = "app.folio.notes.ACTION_OPEN_TODOS";
    public static final String ACTION_COPY_TEXT = "app.folio.notes.ACTION_COPY_TEXT";
    public static final String ACTION_SET_MODE = "app.folio.notes.ACTION_SET_MODE";
    public static final String ACTION_CYCLE_STICKY = "app.folio.notes.ACTION_CYCLE_STICKY";
    public static final String ACTION_CYCLE_LIST = "app.folio.notes.ACTION_CYCLE_LIST";
    public static final String ACTION_TOGGLE_TASK = "app.folio.notes.ACTION_TOGGLE_TASK";

    public static final String EXTRA_NOTE_ID = "note_id";
    public static final String EXTRA_ITEM_ID = "item_id";
    public static final String EXTRA_WIDGET_ID = "widget_id";
    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_DELTA = "delta";
    public static final String EXTRA_TASK_INDEX = "task_index";
    public static final String EXTRA_COPY_TEXT = "copy_text";

    private static final String MODE_NOTES = "notes";
    private static final String MODE_TASKS = "tasks";
    private static final String MODE_STICKY = "sticky";
    private static final String MODE_CLIPS = "clips";

    private static final int[] NOTE_ROWS = { R.id.w_note_1, R.id.w_note_2, R.id.w_note_3, R.id.w_note_4 };
    private static final int[] NOTE_TITLES = { R.id.w_note_1_title, R.id.w_note_2_title, R.id.w_note_3_title, R.id.w_note_4_title };
    private static final int[] NOTE_SUBS = { R.id.w_note_1_sub, R.id.w_note_2_sub, R.id.w_note_3_sub, R.id.w_note_4_sub };
    private static final int[] NOTE_TIMES = { R.id.w_note_1_time, R.id.w_note_2_time, R.id.w_note_3_time, R.id.w_note_4_time };

    private static final int[] TASK_ROWS = { R.id.w_task_1, R.id.w_task_2, R.id.w_task_3, R.id.w_task_4, R.id.w_task_5 };
    private static final int[] TASK_CHKS = { R.id.w_task_1_chk, R.id.w_task_2_chk, R.id.w_task_3_chk, R.id.w_task_4_chk, R.id.w_task_5_chk };
    private static final int[] TASK_TEXTS = { R.id.w_task_1_text, R.id.w_task_2_text, R.id.w_task_3_text, R.id.w_task_4_text, R.id.w_task_5_text };
    private static final int[] TASK_NOTES = { R.id.w_task_1_note, R.id.w_task_2_note, R.id.w_task_3_note, R.id.w_task_4_note, R.id.w_task_5_note };

    private static final int[] STASK_ROWS = { R.id.w_stask_1, R.id.w_stask_2, R.id.w_stask_3, R.id.w_stask_4 };
    private static final int[] STASK_CHKS = { R.id.w_stask_1_chk, R.id.w_stask_2_chk, R.id.w_stask_3_chk, R.id.w_stask_4_chk };
    private static final int[] STASK_TEXTS = { R.id.w_stask_1_text, R.id.w_stask_2_text, R.id.w_stask_3_text, R.id.w_stask_4_text };

    private static final int[] CLIP_ROWS = { R.id.w_c_1, R.id.w_c_2, R.id.w_c_3, R.id.w_c_4 };
    private static final int[] CLIP_MAINS = { R.id.w_c_1_main, R.id.w_c_2_main, R.id.w_c_3_main, R.id.w_c_4_main };
    private static final int[] CLIP_METAS = { R.id.w_c_1_meta, R.id.w_c_2_meta, R.id.w_c_3_meta, R.id.w_c_4_meta };
    private static final int[] CLIP_TEXTS = { R.id.w_c_1_text, R.id.w_c_2_text, R.id.w_c_3_text, R.id.w_c_4_text };
    private static final int[] CLIP_COPYS = { R.id.w_c_1_copy, R.id.w_c_2_copy, R.id.w_c_3_copy, R.id.w_c_4_copy };

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (action == null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        if (ACTION_COPY_TEXT.equals(action)) {
            String text = intent.getStringExtra(EXTRA_COPY_TEXT);
            if (text != null && !text.isEmpty()) {
                ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Folio", text));
                    Toast.makeText(context, "Copied to clipboard", Toast.LENGTH_SHORT).show();
                }
            }
        } else if (ACTION_SET_MODE.equals(action)) {
            int wid = intent.getIntExtra(EXTRA_WIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            String mode = intent.getStringExtra(EXTRA_MODE);
            if (wid != AppWidgetManager.INVALID_APPWIDGET_ID && mode != null) {
                prefs.edit().putString("mode_" + wid, mode).apply();
                updateWidget(context, AppWidgetManager.getInstance(context), wid);
            }
        } else if (ACTION_CYCLE_STICKY.equals(action)) {
            int wid = intent.getIntExtra(EXTRA_WIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            int delta = intent.getIntExtra(EXTRA_DELTA, 1);
            if (wid != AppWidgetManager.INVALID_APPWIDGET_ID) {
                int cur = prefs.getInt("sticky_idx_" + wid, 0);
                prefs.edit().putInt("sticky_idx_" + wid, cur + delta).apply();
                updateWidget(context, AppWidgetManager.getInstance(context), wid);
            }
        } else if (ACTION_CYCLE_LIST.equals(action)) {
            int wid = intent.getIntExtra(EXTRA_WIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            int delta = intent.getIntExtra(EXTRA_DELTA, 1);
            if (wid != AppWidgetManager.INVALID_APPWIDGET_ID) {
                int cur = prefs.getInt("list_idx_" + wid, 0);
                prefs.edit().putInt("list_idx_" + wid, cur + delta).apply();
                updateWidget(context, AppWidgetManager.getInstance(context), wid);
            }
        } else if (ACTION_TOGGLE_TASK.equals(action)) {
            String noteId = intent.getStringExtra(EXTRA_NOTE_ID);
            String itemId = intent.getStringExtra(EXTRA_ITEM_ID);
            int taskIndex = intent.getIntExtra(EXTRA_TASK_INDEX, -1);
            if (noteId != null && (taskIndex >= 0 || (itemId != null && !itemId.isEmpty()))) {
                toggleTaskLocally(context, prefs, noteId, itemId, taskIndex);
                refreshAll(context);
            }
        }
    }

    private void toggleTaskLocally(Context context, SharedPreferences prefs, String noteId, String itemId, int taskIndex) {
        String raw = prefs.getString(KEY_PAYLOAD, null);
        if (raw == null) return;
        try {
            JSONObject obj = new JSONObject(raw);
            boolean nextChecked = true;
            boolean found = false;

            // Flip inside Keep-style todoLists array
            if (noteId.startsWith("list:") && itemId != null) {
                String listId = noteId.substring(5);
                JSONArray lists = obj.optJSONArray("todoLists");
                if (lists != null) {
                    for (int i = 0; i < lists.length(); i++) {
                        JSONObject l = lists.getJSONObject(i);
                        if (listId.equals(l.optString("id"))) {
                            JSONArray items = l.optJSONArray("items");
                            if (items != null) {
                                int doneCnt = 0;
                                for (int j = 0; j < items.length(); j++) {
                                    JSONObject it = items.getJSONObject(j);
                                    if (itemId.equals(it.optString("id"))) {
                                        nextChecked = !it.optBoolean("checked", false);
                                        it.put("checked", nextChecked);
                                        found = true;
                                    }
                                    if (it.optBoolean("checked", false)) doneCnt++;
                                }
                                l.put("doneCount", doneCnt);
                            }
                        }
                    }
                }
            }

            // Flip inside global tasks array
            JSONArray tasks = obj.optJSONArray("tasks");
            if (tasks != null) {
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject t = tasks.getJSONObject(i);
                    if (noteId.equals(t.optString("noteId")) && t.optInt("index") == taskIndex) {
                        nextChecked = !t.optBoolean("checked", false);
                        t.put("checked", nextChecked);
                        found = true;
                    }
                }
            }

            // Flip inside per-note tasks array (for Sticky Note mode)
            JSONArray notes = obj.optJSONArray("notes");
            if (notes != null) {
                for (int i = 0; i < notes.length(); i++) {
                    JSONObject n = notes.getJSONObject(i);
                    if (noteId.equals(n.optString("id"))) {
                        JSONArray ntasks = n.optJSONArray("tasks");
                        if (ntasks != null) {
                            for (int j = 0; j < ntasks.length(); j++) {
                                JSONObject t = ntasks.getJSONObject(j);
                                if (t.optInt("index") == taskIndex) {
                                    if (!found) {
                                        nextChecked = !t.optBoolean("checked", false);
                                        found = true;
                                    }
                                    t.put("checked", nextChecked);
                                }
                            }
                        }
                    }
                }
            }

            if (!found) return;

            JSONArray pending = new JSONArray(prefs.getString(KEY_PENDING_TOGGLES, "[]"));
            JSONObject entry = new JSONObject();
            entry.put("noteId", noteId);
            entry.put("taskIndex", taskIndex);
            if (itemId != null && !itemId.isEmpty()) entry.put("itemId", itemId);
            entry.put("checked", nextChecked);
            pending.put(entry);

            prefs.edit()
                .putString(KEY_PAYLOAD, obj.toString())
                .putString(KEY_PENDING_TOGGLES, pending.toString())
                .apply();

            Toast.makeText(context, nextChecked ? "Done" : "Reopened", Toast.LENGTH_SHORT).show();
            FolioNativePlugin.dispatchIntent("sync-widget-toggles", null, null);
        } catch (Exception ignored) {}
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, widgetId);
        }
    }

    public static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(context, FolioNotesWidgetProvider.class));
        for (int id : ids) updateWidget(context, mgr, id);
    }

    private static void updateWidget(Context context, AppWidgetManager mgr, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.folio_notes_widget);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        String mode = prefs.getString("mode_" + widgetId, MODE_NOTES);
        int baseReq = widgetId * 100;

        // Header actions
        views.setOnClickPendingIntent(R.id.w_header_brand, activityIntent(context, Intent.ACTION_MAIN, null, baseReq + 1));
        views.setOnClickPendingIntent(R.id.w_btn_new, activityIntent(context, FolioWidgetProvider.ACTION_NEW_NOTE, null, baseReq + 2));
        views.setOnClickPendingIntent(R.id.w_btn_paste, activityIntent(context, FolioWidgetProvider.ACTION_CLIP_INBOX, null, baseReq + 3));

        // Mode switcher tabs
        bindTab(context, views, R.id.w_tab_notes, widgetId, MODE_NOTES, mode.equals(MODE_NOTES), baseReq + 10);
        bindTab(context, views, R.id.w_tab_tasks, widgetId, MODE_TASKS, mode.equals(MODE_TASKS), baseReq + 11);
        bindTab(context, views, R.id.w_tab_sticky, widgetId, MODE_STICKY, mode.equals(MODE_STICKY), baseReq + 12);
        bindTab(context, views, R.id.w_tab_clips, widgetId, MODE_CLIPS, mode.equals(MODE_CLIPS), baseReq + 13);

        views.setViewVisibility(R.id.w_pane_notes, mode.equals(MODE_NOTES) ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.w_pane_tasks, mode.equals(MODE_TASKS) ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.w_pane_sticky, mode.equals(MODE_STICKY) ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.w_pane_clips, mode.equals(MODE_CLIPS) ? View.VISIBLE : View.GONE);

        String raw = prefs.getString(KEY_PAYLOAD, null);
        JSONObject data = new JSONObject();
        if (raw != null) {
            try { data = new JSONObject(raw); } catch (Exception ignored) {}
        }

        JSONArray notes = data.optJSONArray("notes");
        if (notes == null) notes = new JSONArray();
        JSONArray clips = data.optJSONArray("clips");
        if (clips == null) clips = new JSONArray();
        JSONArray tasks = data.optJSONArray("tasks");
        if (tasks == null) tasks = new JSONArray();
        JSONArray todoLists = data.optJSONArray("todoLists");
        if (todoLists == null) todoLists = new JSONArray();
        String pinnedWidgetId = data.optString("widgetNoteId", "");

        if (mode.equals(MODE_NOTES)) {
            renderNotesPane(context, views, notes, clips, baseReq);
        } else if (mode.equals(MODE_TASKS)) {
            renderTasksPane(context, views, prefs, widgetId, todoLists, tasks, baseReq);
        } else if (mode.equals(MODE_STICKY)) {
            renderStickyPane(context, views, prefs, widgetId, notes, pinnedWidgetId, baseReq);
        } else if (mode.equals(MODE_CLIPS)) {
            renderClipsPane(context, views, clips, baseReq);
        }

        mgr.updateAppWidget(widgetId, views);
    }

    private static void renderNotesPane(Context context, RemoteViews views, JSONArray notes, JSONArray clips, int baseReq) {
        if (clips.length() > 0) {
            JSONObject clip = clips.optJSONObject(0);
            String content = clip != null ? clip.optString("content", "") : "";
            if (!content.isEmpty()) {
                views.setViewVisibility(R.id.w_clip_row, View.VISIBLE);
                String device = clip.optString("device", "Synced");
                String kind = clip.optString("kind", "text");
                views.setTextViewText(R.id.w_clip_meta, "CLIPBOARD · " + device.toUpperCase() + " · " + kind.toUpperCase());
                views.setTextViewText(R.id.w_clip_text, clip.optString("preview", content));
                views.setOnClickPendingIntent(R.id.w_clip_main, activityIntent(context, ACTION_OPEN_CLIPBOARD, null, baseReq + 20));
                views.setOnClickPendingIntent(R.id.w_clip_copy, copyBroadcastIntent(context, content, baseReq + 21));
            } else {
                views.setViewVisibility(R.id.w_clip_row, View.GONE);
            }
        } else {
            views.setViewVisibility(R.id.w_clip_row, View.GONE);
        }

        int count = Math.min(notes.length(), NOTE_ROWS.length);
        views.setViewVisibility(R.id.w_notes_empty, count == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < NOTE_ROWS.length; i++) {
            if (i < count) {
                JSONObject n = notes.optJSONObject(i);
                String id = n.optString("id", "");
                views.setViewVisibility(NOTE_ROWS[i], View.VISIBLE);
                views.setTextViewText(NOTE_TITLES[i], n.optString("title", "New Note"));
                String sub = n.optString("snippet", "");
                views.setTextViewText(NOTE_SUBS[i], sub.isEmpty() ? "No additional text" : sub);
                views.setTextViewText(NOTE_TIMES[i], n.optString("time", ""));
                views.setOnClickPendingIntent(NOTE_ROWS[i], activityIntent(context, ACTION_OPEN_NOTE, id, baseReq + 30 + i));
            } else {
                views.setViewVisibility(NOTE_ROWS[i], View.GONE);
            }
        }
    }

    private static void renderTasksPane(
        Context context, RemoteViews views, SharedPreferences prefs, int widgetId,
        JSONArray todoLists, JSONArray fallbackTasks, int baseReq
    ) {
        if (todoLists.length() > 0) {
            int offset = prefs.getInt("list_idx_" + widgetId, 0);
            int len = todoLists.length();
            int idx = ((offset % len) + len) % len;
            JSONObject list = todoLists.optJSONObject(idx);

            String listId = list.optString("id", "");
            String title = list.optString("title", "Checklist");
            int doneCount = list.optInt("doneCount", 0);
            int totalCount = list.optInt("totalCount", 0);
            JSONArray items = list.optJSONArray("items");
            if (items == null) items = new JSONArray();

            views.setViewVisibility(R.id.w_tlist_bar, View.VISIBLE);
            views.setTextViewText(R.id.w_tlist_title, title.toUpperCase());
            views.setTextViewText(R.id.w_tlist_progress, doneCount + "/" + totalCount);
            views.setOnClickPendingIntent(R.id.w_tlist_title, activityIntent(context, ACTION_OPEN_TODOS, null, baseReq + 37));
            views.setOnClickPendingIntent(R.id.w_tlist_prev, cycleListIntent(context, widgetId, -1, baseReq + 38));
            views.setOnClickPendingIntent(R.id.w_tlist_next, cycleListIntent(context, widgetId, 1, baseReq + 39));

            int count = Math.min(items.length(), TASK_ROWS.length);
            views.setViewVisibility(R.id.w_tasks_empty, count == 0 ? View.VISIBLE : View.GONE);
            if (count == 0) views.setTextViewText(R.id.w_tasks_empty, "No items in " + title + " yet");
            for (int i = 0; i < TASK_ROWS.length; i++) {
                if (i < count) {
                    JSONObject it = items.optJSONObject(i);
                    boolean checked = it.optBoolean("checked", false);
                    String itemId = it.optString("id", "");
                    views.setViewVisibility(TASK_ROWS[i], View.VISIBLE);
                    views.setImageViewResource(TASK_CHKS[i], checked ? R.drawable.widget_check_on : R.drawable.widget_check_off);
                    views.setTextViewText(TASK_TEXTS[i], it.optString("text", ""));
                    views.setTextColor(TASK_TEXTS[i], checked ? Color.parseColor("#71717A") : Color.parseColor("#EDEDEF"));
                    views.setViewVisibility(TASK_NOTES[i], View.GONE);
                    views.setOnClickPendingIntent(TASK_ROWS[i], toggleListItemIntent(context, "list:" + listId, itemId, i, baseReq + 40 + i));
                } else {
                    views.setViewVisibility(TASK_ROWS[i], View.GONE);
                }
            }
            return;
        }

        // Fallback to note checklists if user hasn't created any checklist cards yet
        views.setViewVisibility(R.id.w_tlist_bar, View.GONE);
        int count = Math.min(fallbackTasks.length(), TASK_ROWS.length);
        views.setViewVisibility(R.id.w_tasks_empty, count == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < TASK_ROWS.length; i++) {
            if (i < count) {
                JSONObject t = fallbackTasks.optJSONObject(i);
                boolean checked = t.optBoolean("checked", false);
                String noteId = t.optString("noteId", "");
                int idx = t.optInt("index", i);
                views.setViewVisibility(TASK_ROWS[i], View.VISIBLE);
                views.setImageViewResource(TASK_CHKS[i], checked ? R.drawable.widget_check_on : R.drawable.widget_check_off);
                views.setTextViewText(TASK_TEXTS[i], t.optString("text", ""));
                views.setTextColor(TASK_TEXTS[i], checked ? Color.parseColor("#71717A") : Color.parseColor("#EDEDEF"));
                views.setViewVisibility(TASK_NOTES[i], View.VISIBLE);
                views.setTextViewText(TASK_NOTES[i], t.optString("noteTitle", ""));
                views.setOnClickPendingIntent(TASK_ROWS[i], toggleTaskIntent(context, noteId, idx, baseReq + 40 + i));
            } else {
                views.setViewVisibility(TASK_ROWS[i], View.GONE);
            }
        }
    }

    private static void renderStickyPane(
        Context context, RemoteViews views, SharedPreferences prefs, int widgetId,
        JSONArray notes, String pinnedWidgetId, int baseReq
    ) {
        if (notes.length() == 0) {
            views.setTextViewText(R.id.w_sticky_badge, "STICKY NOTE");
            views.setTextViewText(R.id.w_sticky_title, "No notes yet");
            views.setViewVisibility(R.id.w_sticky_body, View.VISIBLE);
            views.setTextViewText(R.id.w_sticky_body, "Create a note or tap Pin to Phone Widget in Folio.");
            for (int r : STASK_ROWS) views.setViewVisibility(r, View.GONE);
            return;
        }

        // Order notes with pinnedWidgetId at index 0
        int offset = prefs.getInt("sticky_idx_" + widgetId, 0);
        int len = notes.length();
        int idx = ((offset % len) + len) % len;

        JSONObject target = notes.optJSONObject(idx);
        if (idx == 0 && pinnedWidgetId != null && !pinnedWidgetId.isEmpty()) {
            for (int i = 0; i < len; i++) {
                JSONObject cand = notes.optJSONObject(i);
                if (pinnedWidgetId.equals(cand.optString("id"))) {
                    target = cand;
                    break;
                }
            }
        }

        String id = target.optString("id", "");
        String title = target.optString("title", "Untitled");
        String body = target.optString("body", target.optString("snippet", ""));
        boolean isPinned = pinnedWidgetId != null && pinnedWidgetId.equals(id);
        JSONArray ntasks = target.optJSONArray("tasks");

        views.setTextViewText(R.id.w_sticky_badge, isPinned ? "PINNED NOTE" : ("NOTE " + (idx + 1) + " / " + len));
        views.setTextViewText(R.id.w_sticky_title, title);
        views.setOnClickPendingIntent(R.id.w_sticky_title, activityIntent(context, ACTION_OPEN_NOTE, id, baseReq + 50));
        views.setOnClickPendingIntent(R.id.w_sticky_copy, copyBroadcastIntent(context, title + (body.isEmpty() ? "" : "\n" + body), baseReq + 51));
        views.setOnClickPendingIntent(R.id.w_sticky_prev, cycleStickyIntent(context, widgetId, -1, baseReq + 52));
        views.setOnClickPendingIntent(R.id.w_sticky_next, cycleStickyIntent(context, widgetId, 1, baseReq + 53));

        if (ntasks != null && ntasks.length() > 0 && !target.optBoolean("locked", false)) {
            views.setViewVisibility(R.id.w_sticky_body, View.GONE);
            int tc = Math.min(ntasks.length(), STASK_ROWS.length);
            for (int i = 0; i < STASK_ROWS.length; i++) {
                if (i < tc) {
                    JSONObject t = ntasks.optJSONObject(i);
                    boolean checked = t.optBoolean("checked", false);
                    int tIdx = t.optInt("index", i);
                    views.setViewVisibility(STASK_ROWS[i], View.VISIBLE);
                    views.setImageViewResource(STASK_CHKS[i], checked ? R.drawable.widget_check_on : R.drawable.widget_check_off);
                    views.setTextViewText(STASK_TEXTS[i], t.optString("text", ""));
                    views.setTextColor(STASK_TEXTS[i], checked ? Color.parseColor("#71717A") : Color.parseColor("#EDEDEF"));
                    views.setOnClickPendingIntent(STASK_ROWS[i], toggleTaskIntent(context, id, tIdx, baseReq + 55 + i));
                } else {
                    views.setViewVisibility(STASK_ROWS[i], View.GONE);
                }
            }
        } else {
            for (int r : STASK_ROWS) views.setViewVisibility(r, View.GONE);
            views.setViewVisibility(R.id.w_sticky_body, View.VISIBLE);
            views.setTextViewText(R.id.w_sticky_body, body.isEmpty() ? "Tap to start writing…" : body);
            views.setOnClickPendingIntent(R.id.w_sticky_body, activityIntent(context, ACTION_OPEN_NOTE, id, baseReq + 54));
        }
    }

    private static void renderClipsPane(Context context, RemoteViews views, JSONArray clips, int baseReq) {
        int count = Math.min(clips.length(), CLIP_ROWS.length);
        views.setViewVisibility(R.id.w_clips_empty, count == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < CLIP_ROWS.length; i++) {
            if (i < count) {
                JSONObject c = clips.optJSONObject(i);
                String content = c.optString("content", "");
                String kind = c.optString("kind", "text");
                String device = c.optString("device", "Synced");
                views.setViewVisibility(CLIP_ROWS[i], View.VISIBLE);
                views.setTextViewText(CLIP_METAS[i], kind.toUpperCase() + " · " + device);
                views.setTextViewText(CLIP_TEXTS[i], c.optString("preview", content));
                views.setOnClickPendingIntent(CLIP_COPYS[i], copyBroadcastIntent(context, content, baseReq + 70 + i));

                // Tapping a Link clip opens it directly in the browser without opening Folio!
                if ("link".equals(kind)) {
                    String href = content.startsWith("http") ? content : ("https://" + content);
                    Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(href));
                    browser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    PendingIntent pi = PendingIntent.getActivity(
                        context, baseReq + 80 + i, browser, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    views.setOnClickPendingIntent(CLIP_MAINS[i], pi);
                } else {
                    views.setOnClickPendingIntent(CLIP_MAINS[i], activityIntent(context, ACTION_OPEN_CLIPBOARD, null, baseReq + 80 + i));
                }
            } else {
                views.setViewVisibility(CLIP_ROWS[i], View.GONE);
            }
        }
    }

    private static void bindTab(Context context, RemoteViews views, int viewId, int widgetId, String mode, boolean active, int reqCode) {
        views.setInt(viewId, "setBackgroundResource", active ? R.drawable.widget_tab_on : R.drawable.widget_tab_off);
        views.setTextColor(viewId, active ? Color.parseColor("#F4F4F5") : Color.parseColor("#8C8C96"));
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_SET_MODE);
        i.putExtra(EXTRA_WIDGET_ID, widgetId);
        i.putExtra(EXTRA_MODE, mode);
        PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(viewId, pi);
    }

    private static PendingIntent copyBroadcastIntent(Context context, String text, int reqCode) {
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_COPY_TEXT);
        i.putExtra(EXTRA_COPY_TEXT, text);
        return PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent cycleStickyIntent(Context context, int widgetId, int delta, int reqCode) {
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_CYCLE_STICKY);
        i.putExtra(EXTRA_WIDGET_ID, widgetId);
        i.putExtra(EXTRA_DELTA, delta);
        return PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent cycleListIntent(Context context, int widgetId, int delta, int reqCode) {
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_CYCLE_LIST);
        i.putExtra(EXTRA_WIDGET_ID, widgetId);
        i.putExtra(EXTRA_DELTA, delta);
        return PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent toggleListItemIntent(Context context, String listKey, String itemId, int taskIndex, int reqCode) {
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_TOGGLE_TASK);
        i.putExtra(EXTRA_NOTE_ID, listKey);
        i.putExtra(EXTRA_ITEM_ID, itemId);
        i.putExtra(EXTRA_TASK_INDEX, taskIndex);
        return PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent toggleTaskIntent(Context context, String noteId, int taskIndex, int reqCode) {
        Intent i = new Intent(context, FolioNotesWidgetProvider.class);
        i.setAction(ACTION_TOGGLE_TASK);
        i.putExtra(EXTRA_NOTE_ID, noteId);
        i.putExtra(EXTRA_TASK_INDEX, taskIndex);
        return PendingIntent.getBroadcast(context, reqCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent activityIntent(Context context, String action, String noteId, int reqCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(action);
        if (noteId != null && !noteId.isEmpty()) intent.putExtra(EXTRA_NOTE_ID, noteId);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, reqCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
