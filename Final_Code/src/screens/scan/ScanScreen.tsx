import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Linking, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { recognizeReceipt, isReceiptOcrAvailable } from '../../../modules/receipt-ocr';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { PressableScale } from '../../components/Pressables';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { CleanEditor, type CleanResult } from './CleanEditor';
import { haptic } from '../../theme/haptics';
import { isReducedMotion, pressScale } from '../../theme/motion';
import { elevation, radius, spacing } from '../../theme/theme';

/**
 * Receipt capture: live camera preview, capture button, gallery upload, flash,
 * Google ML Kit document scanner (auto edge detection + perspective correction),
 * retake, then on-device OCR via the native ReceiptOcr Kotlin module.
 */
export function ScanScreen() {
  const { theme } = useSignedIn();
  const { colors } = theme;
  const navigation = useNavigation();
  const focused = useIsFocused();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'capture' | 'ocr' | 'scan'>(null);
  const [error, setError] = useState<string | null>(null);
  // Clean tool: the original `photo` is kept; `clean` holds the strokes and the cleaned copy.
  const [clean, setClean] = useState<CleanResult | null>(null);
  const [editing, setEditing] = useState(false);
  const readUri = clean?.cleaned?.uri ?? photo;

  const capture = async () => {
    if (!camera.current || !ready) return;
    setError(null);
    setBusy('capture');
    haptic.impact();
    try {
      // Full quality JPEG: recompression artefacts hurt small receipt text.
      const pic = await camera.current.takePictureAsync({ quality: 1, skipProcessing: false });
      setPhoto(pic.uri);
      setTorch(false);
    } catch (e) {
      setError(`Could not take the photo: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const pickFromGallery = async () => {
    setError(null);
    try {
      // Android's system photo picker needs no storage permission.
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false });
      if (!res.canceled && res.assets[0]) setPhoto(res.assets[0].uri);
    } catch (e) {
      setError(`Could not open the gallery: ${(e as Error).message}`);
    }
  };

  const autoScan = async () => {
    setError(null);
    setBusy('scan');
    try {
      const res = await CameraView.scanDocumentAsync({ quality: 1 });
      if (res?.pages?.[0]) setPhoto(res.pages[0]);
    } catch (e) {
      setError(`Document scanner unavailable: ${(e as Error).message}. Use the camera or gallery instead.`);
    } finally {
      setBusy(null);
    }
  };

  const discardClean = () => {
    deleteImage(clean?.cleaned?.uri);
    deleteImage(clean?.base.uri);
    setClean(null);
  };

  const retake = () => {
    deleteImage(photo);
    discardClean();
    setPhoto(null);
    setError(null);
  };

  const onCleaned = (r: CleanResult) => {
    // Remove a previous cleaned copy that this one replaces.
    if (clean?.cleaned && clean.cleaned.uri !== r.cleaned?.uri) deleteImage(clean.cleaned.uri);
    setClean(r);
    setEditing(false);
  };

  const process = async () => {
    if (!photo) return;
    setError(null);
    setBusy('ocr');
    try {
      // OCR reads the cleaned image when the Clean tool was used, otherwise the original.
      const uri = readUri!;
      const ocr = await recognizeReceipt(uri);
      if (!ocr.lines.length) {
        setError('No text was found in this image. Make sure the whole receipt is visible, in focus and well lit, then retake.');
        return;
      }
      navigation.navigate('ReceiptReview', { ocr, imageUri: uri, temporary: true });
      // The review screen owns `uri` from here; the other working copies are no longer needed.
      if (uri !== photo) deleteImage(photo);
      if (clean && clean.base.uri !== uri) deleteImage(clean.base.uri);
      setClean(null);
      setPhoto(null);
    } catch (e) {
      setError((e as Error).message || 'Text recognition failed.');
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <View style={styles.header}>
      <AppText variant="h1">Scan receipt</AppText>
      <AppText tone="muted">Fit the whole receipt in the frame. Text is read on your phone, offline.</AppText>
    </View>
  );

  if (!isReceiptOcrAvailable) {
    return (
      <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: colors.background }]}>
        {header}
        <View style={{ padding: spacing.lg }}>
          <InfoBanner tone="warning" icon="alert-triangle" text="On-device OCR needs the installed PrudenceMoney Android build. It is not available in Expo Go." />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: colors.background }]}>
      {header}
      <View style={[styles.preview, { backgroundColor: '#0B0F0D', borderColor: colors.border }]}>
        {photo ? (
          <Image source={{ uri: readUri! }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={clean?.cleaned ? 'Cleaned receipt' : 'Captured receipt'} />
        ) : !permission ? (
          <ActivityIndicator color="#fff" style={{ flex: 1 }} />
        ) : !permission.granted ? (
          <View style={styles.permission}>
            <Feather name="camera-off" size={32} color="#E7ECE9" />
            <AppText style={{ color: '#E7ECE9', textAlign: 'center', marginVertical: spacing.md }}>
              Camera access is needed to photograph receipts. You can still upload a photo from your gallery.
            </AppText>
            {permission.canAskAgain ? (
              <Button title="Allow camera" onPress={requestPermission} compact />
            ) : (
              <Button title="Open settings" onPress={() => Linking.openSettings()} compact />
            )}
          </View>
        ) : focused ? (
          <>
            <CameraView
              ref={camera}
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torch}
              autofocus="on"
              onCameraReady={() => setReady(true)}
              onMountError={(e) => setError(`Camera error: ${e.message}`)}
            />
            <View pointerEvents="none" style={styles.frame}>
              {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
                <View key={c} style={[styles.corner, cornerStyle[c]]} />
              ))}
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={torch ? 'Turn flash off' : 'Turn flash on'}
              onPress={() => setTorch((t) => !t)}
              scaleTo={pressScale.icon}
              style={[styles.flash, torch && { backgroundColor: 'rgba(255,214,102,0.9)' }]}
            >
              <Feather name={torch ? 'zap' : 'zap-off'} size={20} color={torch ? '#1A1405' : '#fff'} />
            </PressableScale>
          </>
        ) : null}
        {photo && clean?.cleaned && busy !== 'ocr' ? (
          <View style={styles.cleanBadge} pointerEvents="none">
            <Feather name="edit-3" size={12} color="#fff" />
            <AppText variant="caption" style={{ color: '#fff', marginLeft: 4 }}>
              Cleaned
            </AppText>
          </View>
        ) : null}
        {busy === 'ocr' ? <ReadingOverlay /> : null}
      </View>

      <View style={styles.controls}>
        {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
        {photo ? (
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Button title="Retake" kind="ghost" icon="rotate-ccw" onPress={retake} disabled={busy === 'ocr'} style={{ flex: 1 }} />
            <Button title="Clean" kind="ghost" icon="edit-3" onPress={() => setEditing(true)} disabled={busy === 'ocr'} style={{ flex: 1 }} />
            <Button title="Read receipt" icon="file-text" onPress={process} loading={busy === 'ocr'} style={{ flex: 1.4 }} />
          </View>
        ) : (
          <>
            <View style={styles.secondaryRow}>
              <PressableScale accessibilityRole="button" onPress={pickFromGallery} scaleTo={pressScale.card} style={[styles.secondary, elevation(theme, 1), { borderColor: theme.dark ? colors.border : 'transparent', backgroundColor: colors.surface }]}>
                <Feather name="image" size={18} color={colors.primary} />
                <AppText variant="small" style={{ marginLeft: 8, fontWeight: '600' }}>
                  Upload from Gallery
                </AppText>
              </PressableScale>
              {CameraView.isDocumentScannerAvailable ? (
                <PressableScale accessibilityRole="button" onPress={autoScan} disabled={!!busy} scaleTo={pressScale.card} style={[styles.secondary, elevation(theme, 1), { borderColor: theme.dark ? colors.border : 'transparent', backgroundColor: colors.surface }]}>
                  <Feather name="crop" size={18} color={colors.primary} />
                  <AppText variant="small" style={{ marginLeft: 8, fontWeight: '600' }}>
                    Auto-crop scan
                  </AppText>
                </PressableScale>
              ) : null}
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Capture receipt"
              accessibilityState={{ disabled: !permission?.granted || !ready || !!busy, busy: busy === 'capture' }}
              onPress={capture}
              disabled={!permission?.granted || !ready || !!busy}
              scaleTo={0.9}
              style={[styles.shutterOuter, { borderColor: colors.primary, opacity: !permission?.granted || !ready ? 0.4 : 1 }]}
            >
              <View style={[styles.shutterInner, { backgroundColor: colors.primary }]}>
                {busy === 'capture' ? <ActivityIndicator color={colors.onPrimary} /> : <Feather name="camera" size={26} color={colors.onPrimary} />}
              </View>
            </PressableScale>
          </>
        )}
      </View>
      {photo && editing ? <CleanEditor visible photo={photo} initial={clean} onCancel={() => setEditing(false)} onDone={onCleaned} /> : null}
    </SafeAreaView>
  );
}

/**
 * Shown over the photo while OCR runs: the image dims, and a soft light band sweeps down
 * the receipt (native driver). Under reduced motion only the spinner and label remain.
 */
function ReadingOverlay() {
  const [fade] = useState(() => new Animated.Value(0));
  const [sweep] = useState(() => new Animated.Value(0));
  const [height, setHeight] = useState(0);
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    if (isReducedMotion()) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [fade, sweep]);
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.processing, { opacity: fade }]}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Reading receipt"
    >
      {height && !isReducedMotion() ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.sweep, { transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [-40, height] }) }] }]}
        />
      ) : null}
      <View style={styles.readingPill}>
        <ActivityIndicator color="#fff" />
        <AppText variant="bodyStrong" style={{ color: '#fff', marginLeft: spacing.sm }}>
          Reading receipt…
        </AppText>
      </View>
    </Animated.View>
  );
}
const C = 26;
const cornerStyle = {
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 10 },
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.md },
  preview: { flex: 1, marginHorizontal: spacing.lg, borderRadius: radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  frame: { position: 'absolute', top: '7%', bottom: '7%', left: '9%', right: '9%' },
  corner: { position: 'absolute', width: C, height: C, borderColor: 'rgba(255,255,255,0.9)' },
  flash: { position: 'absolute', top: spacing.md, right: spacing.md, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  cleanBadge: { position: 'absolute', bottom: spacing.md, right: spacing.md, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  processing: { backgroundColor: 'rgba(6,12,9,0.55)', alignItems: 'center', justifyContent: 'center' },
  sweep: { position: 'absolute', left: 0, right: 0, top: 0, height: 40, backgroundColor: 'rgba(124,194,163,0.22)', borderBottomWidth: 2, borderBottomColor: 'rgba(160,230,195,0.85)' },
  readingPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: spacing.lg, paddingVertical: 10, borderRadius: radius.pill },
  controls: { padding: spacing.lg, paddingBottom: spacing.md },
  secondaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  secondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, minHeight: 48, paddingHorizontal: spacing.sm },
  shutterOuter: { alignSelf: 'center', width: 78, height: 78, borderRadius: 39, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
});
