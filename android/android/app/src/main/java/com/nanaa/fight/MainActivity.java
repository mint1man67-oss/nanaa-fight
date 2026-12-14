package com.nanaa.fight;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NanaaNetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
