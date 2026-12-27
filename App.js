// PIUM – Láser Tag AR. © 2026. Todos los derechos reservados.
// La app es un contenedor: pide la cámara, mantiene la pantalla encendida y carga el juego.
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StatusBar, BackHandler, PermissionsAndroid, Vibration, StyleSheet, Platform, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { activateKeepAwakeAsync } from 'expo-keep-awake';
import * as NavigationBar from 'expo-navigation-bar';

const GAME = 'https://gamechill0002-stack.github.io/pium/';

export default function App() {
  const web = useRef(null);
  const [cam, setCam] = useState(null);       // null = preguntando, true/false
  const [fail, setFail] = useState(false);
  const [n, setN] = useState(0);              // para recargar

  const askCamera = useCallback(async () => {
    if (Platform.OS !== 'android') { setCam(true); return; }
    try {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
      setCam(r === PermissionsAndroid.RESULTS.GRANTED);
    } catch (e) { setCam(false); }
  }, []);

  useEffect(() => {
    askCamera();
    activateKeepAwakeAsync().catch(() => {});
    try { NavigationBar.setVisibilityAsync('hidden').catch(() => {}); } catch (e) {}
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (web.current) { web.current.injectJavaScript('window.pium ? window.pium.back() : window.ReactNativeWebView.postMessage(\'{"t":"exit"}\'); true;'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [askCamera]);

  const onMessage = useCallback(e => {
    let m = null; try { m = JSON.parse(e.nativeEvent.data); } catch (x) { return; }
    if (!m) return;
    if (m.t === 'vib') Vibration.vibrate(Math.max(5, Math.min(600, Number(m.ms) || 20)));
    else if (m.t === 'exit') BackHandler.exitApp();
  }, []);

  if (cam === null) return <View style={s.fill}><StatusBar hidden /><ActivityIndicator color="#22E1FF" size="large" /></View>;
  if (cam === false) return (
    <View style={s.fill}><StatusBar hidden />
      <Text style={s.h}>PIUM necesita la cámara</Text>
      <Text style={s.p}>El juego muestra lo que ve tu cámara para apuntar a tu rival. No se graba ni se envía ningún video.</Text>
      <TouchableOpacity style={s.b} onPress={askCamera}><Text style={s.bt}>Dar permiso</Text></TouchableOpacity>
    </View>);
  if (fail) return (
    <View style={s.fill}><StatusBar hidden />
      <Text style={s.h}>Sin conexión</Text>
      <Text style={s.p}>PIUM necesita internet para cargar. Revisa tu wifi o tus datos.</Text>
      <TouchableOpacity style={s.b} onPress={() => { setFail(false); setN(x => x + 1); }}><Text style={s.bt}>Reintentar</Text></TouchableOpacity>
    </View>);

  return (
    <View style={s.root}>
      <StatusBar hidden />
      <WebView
        key={n}
        ref={web}
        source={{ uri: GAME + '?app=1&t=' + Date.now() }}
        style={s.web}
        originWhitelist={['https://*']}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        mediaCapturePermissionGrantType="grant"
        setSupportMultipleWindows={false}
        overScrollMode="never"
        textZoom={100}
        setBuiltInZoomControls={false}
        androidLayerType="hardware"
        onMessage={onMessage}
        onShouldStartLoadWithRequest={r => r.url.startsWith(GAME) || r.url.startsWith('about:')}
        onError={() => setFail(true)}
        onHttpError={e => { if (e.nativeEvent.url && e.nativeEvent.url.startsWith(GAME + '?') && e.nativeEvent.statusCode >= 400) setFail(true); }}
        onRenderProcessGone={() => setN(x => x + 1)}
      />
    </View>);
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1020' },
  web: { flex: 1, backgroundColor: '#0B1020' },
  fill: { flex: 1, backgroundColor: '#0B1020', alignItems: 'center', justifyContent: 'center', padding: 32 },
  h: { color: '#22E1FF', fontSize: 26, fontWeight: '900', marginBottom: 10, textAlign: 'center' },
  p: { color: '#C9D2EE', fontSize: 16, textAlign: 'center', maxWidth: 520, marginBottom: 22, lineHeight: 22 },
  b: { backgroundColor: '#22E1FF', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 16 },
  bt: { color: '#0B1020', fontSize: 18, fontWeight: '900' },
});
