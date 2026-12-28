package com.stitchworx.breedlog;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "BreedLogGuides")
public class BreedLogGuidesPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String path = call.getString("path");
        if (!"/guide/tour/BREEDLOG-tour.pdf".equals(path) && !"/guide/za/BREEDLOG-manual.pdf".equals(path)) {
            call.reject("Unknown guide");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_TITLE, path.substring(path.lastIndexOf('/') + 1));
        startActivityForResult(call, intent, "saveResult");
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        execute(() -> {
            try (InputStream input = getContext().getAssets().open("public" + call.getString("path"));
                 OutputStream output = getContext().getContentResolver().openOutputStream(target, "wt")) {
                if (output == null) throw new IOException("No output stream");
                byte[] buffer = new byte[65536];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            } catch (IOException | RuntimeException error) {
                call.reject("Could not save PDF", error);
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }
}
