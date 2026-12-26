package app.folio.notes;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FolioNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action) && "text/plain".equals(intent.getType())) {
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.isEmpty()) {
                FolioNativePlugin.dispatchIntent("share", subject, text);
            }
        } else if (FolioWidgetProvider.ACTION_NEW_NOTE.equals(action)) {
            FolioNativePlugin.dispatchIntent("new-note", null, null);
        } else if (FolioWidgetProvider.ACTION_CLIP_INBOX.equals(action)) {
            FolioNativePlugin.dispatchIntent("clip-inbox", null, null);
        } else if (FolioNotesWidgetProvider.ACTION_OPEN_CLIPBOARD.equals(action)) {
            FolioNativePlugin.dispatchIntent("open-clipboard", null, null);
        } else if (FolioNotesWidgetProvider.ACTION_OPEN_TODOS.equals(action)) {
            FolioNativePlugin.dispatchIntent("open-todos", null, null);
        } else if (FolioNotesWidgetProvider.ACTION_OPEN_NOTE.equals(action)) {
            String noteId = intent.getStringExtra(FolioNotesWidgetProvider.EXTRA_NOTE_ID);
            if (noteId != null && !noteId.isEmpty()) {
                FolioNativePlugin.dispatchIntent("open-note", noteId, null);
            }
        }
    }
}
