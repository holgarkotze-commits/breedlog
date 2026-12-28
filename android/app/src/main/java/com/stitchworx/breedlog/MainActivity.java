package com.stitchworx.breedlog;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle state) {
        registerPlugin(BreedLogGuidesPlugin.class);
        super.onCreate(state);
    }
}
