package com.nanaa.fight;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.java_websocket.WebSocket;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.handshake.ServerHandshake;
import org.java_websocket.server.WebSocketServer;

import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * جسر الشبكة المحلية للعبة: الهوست بيفتح WebSocket server على شبكة الهوت سبوت،
 * و الضيف بيتصل بيه. بيعرّض نفس الشكل اللي اللعبة بتدور عليه: window.__NANAA_NET__
 */
@CapacitorPlugin(name = "NanaaNet")
public class NanaaNetPlugin extends Plugin {

    private static final int BASE_PORT = 8765;

    private WebSocketServer server;
    private WebSocketClient client;
    private final List<WebSocket> conns = Collections.synchronizedList(new ArrayList<>());
    private int port = 0;
    private String role = "";

    @Override
    public void load() {
        // اللعبة بتتأكد إنها جوه التطبيق من العلم ده
        getBridge().getWebView().post(() ->
            getBridge().getWebView().evaluateJavascript("window.__NANAA_APP__={native:true};", null));
    }

    @PluginMethod
    public void setRole(PluginCall call) {
        String r = call.getString("role", "host");
        role = r;
        JSObject out = new JSObject();
        if ("host".equals(r)) {
            startServer();
        }
        out.put("ready", port > 0);
        out.put("ip", localIp());
        out.put("port", port);
        call.resolve(out);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ready", "host".equals(role) ? port > 0 : client != null && client.isOpen());
        out.put("ip", localIp());
        out.put("port", port);
        out.put("clients", conns.size());
        call.resolve(out);
    }

    @PluginMethod
    public void clients(PluginCall call) {
        JSObject out = new JSObject();
        out.put("count", conns.size());
        call.resolve(out);
    }

    @PluginMethod
    public void send(PluginCall call) {
        String data = call.getString("data", "");
        if (data == null) data = "";
        try {
            if ("host".equals(role)) {
                synchronized (conns) {
                    for (WebSocket c : conns) { try { c.send(data); } catch (Exception ignored) { } }
                }
            } else if (client != null && client.isOpen()) {
                client.send(data);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String target = call.getString("target", "");
        if (target == null || target.trim().isEmpty()) { call.reject("no target"); return; }
        target = target.trim();
        int p = BASE_PORT;
        String host = target;
        int idx = target.lastIndexOf(':');
        if (idx > 0 && target.indexOf(':') == idx) {
            try { p = Integer.parseInt(target.substring(idx + 1)); host = target.substring(0, idx); } catch (Exception ignored) { }
        }
        try {
            URI uri = new URI("ws://" + host + ":" + p + "/ws");
            role = "guest";
            client = new WebSocketClient(uri) {
                @Override public void onOpen(ServerHandshake h) { emitClient("open", ""); }
                @Override public void onMessage(String message) { emitMessage(message); }
                @Override public void onClose(int code, String reason, boolean remote) { emitClient("close", reason); }
                @Override public void onError(Exception ex) { emitClient("close", ex == null ? "" : ex.getMessage()); }
            };
            client.connectBlocking();
            JSObject out = new JSObject();
            out.put("ready", true);
            out.put("ip", host);
            out.put("port", p);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "connect failed" : e.getMessage());
        }
    }

    private void startServer() {
        if (server != null) return;
        for (int i = 0; i < 12 && port == 0; i++) {
            int p = BASE_PORT + i;
            try {
                WebSocketServer s = new WebSocketServer(new InetSocketAddress(p)) {
                    @Override public void onOpen(WebSocket conn, ClientHandshake handshake) {
                        conns.add(conn);
                        emitClient("connect", "");
                    }
                    @Override public void onClose(WebSocket conn, int code, String reason, boolean remote) {
                        conns.remove(conn);
                        emitClient("close", reason);
                    }
                    @Override public void onMessage(WebSocket conn, String message) { emitMessage(message); }
                    @Override public void onError(WebSocket conn, Exception ex) { }
                    @Override public void onStart() { }
                };
                s.setReuseAddr(true);
                s.start();
                server = s;
                port = p;
            } catch (Exception ignored) { }
        }
    }

    private void emitMessage(String data) {
        JSObject o = new JSObject();
        o.put("data", data);
        notifyListeners("message", o);
    }

    private void emitClient(String event, String message) {
        JSObject o = new JSObject();
        o.put("event", event);
        o.put("message", message == null ? "" : message);
        o.put("count", conns.size());
        notifyListeners("client", o);
    }

    private String localIp() {
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (java.net.InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!a.isLoopbackAddress() && a instanceof java.net.Inet4Address) return a.getHostAddress();
                }
            }
        } catch (Exception ignored) { }
        return "";
    }
}
