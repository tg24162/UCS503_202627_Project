import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { recognizeReceipt, isReceiptOcrAvailable } from '../../../modules/receipt-ocr';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';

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

  const capture = async () => {
    if (!camera.current || !ready) return;
    setError(null);
    setBusy('capture');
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

  const retake = () => {
    deleteImage(photo);
    setPhoto(null);
    setError(null);
  };

  const process = async () => {
    if (!photo) return;
    setError(null);
    setBusy('ocr');
    try {
      const ocr = await recognizeReceipt(photo);
      if (!ocr.lines.length) {
        setError('No text was found in this image. Make sure the whole receipt is visible, in focus and well lit, then retake.');
        return;
      }
      navigation.navigate('ReceiptReview', { ocr, imageUri: photo, temporary: true });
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
          <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="Captured receipt" />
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={torch ? 'Turn flash off' : 'Turn flash on'}
              onPress={() => setTorch((t) => !t)}
              style={styles.flash}
            >
              <Feather name={torch ? 'zap' : 'zap-off'} size={20} color="#fff" />
            </Pressable>
          </>
        ) : null}
        {busy === 'ocr' ? (
          <View style={[StyleSheet.absoluteFill, styles.processing]}>
            <ActivityIndicator color="#fff" size="large" />
            <AppText style={{ color: '#fff', marginTop: spacing.md }}>Reading receipt…</AppText>
          </View>
        ) : null}
      </View>

      <View style={styles.controls}>
        {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
        {photo ? (
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Button title="Retake" kind="ghost" icon="rotate-ccw" onPress={retake} disabled={busy === 'ocr'} style={{ flex: 1 }} />
            <Button title="Read receipt" icon="file-text" onPress={process} loading={busy === 'ocr'} style={{ flex: 2 }} />
          </View>
        ) : (
          <>
            <View style={styles.secondaryRow}>
              <Pressable accessibilityRole="button" onPress={pickFromGallery} style={[styles.secondary, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <Feather name="image" size={18} color={colors.primary} />
                <AppText variant="small" style={{ marginLeft: 8, fontWeight: '600' }}>
                  Upload from Gallery
                </AppText>
              </Pressable>
              {CameraView.isDocumentScannerAvailable ? (
                <Pressable accessibilityRole="button" onPress={autoScan} disabled={!!busy} style={[styles.secondary, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                  <Feather name="crop" size={18} color={colors.primary} />
                  <AppText variant="small" style={{ marginLeft: 8, fontWeight: '600' }}>
                    Auto-crop scan
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Capture receipt"
              onPress={capture}
              disabled={!permission?.granted || !ready || !!busy}
              style={({ pressed }) => [styles.shutterOuter, { borderColor: colors.primary, opacity: !permission?.granted || !ready ? 0.4 : pressed ? 0.7 : 1 }]}
            >
              <View style={[styles.shutterInner, { backgroundColor: colors.primary }]}>
                {busy === 'capture' ? <ActivityIndicator color={colors.onPrimary} /> : <Feather name="camera" size={26} color={colors.onPrimary} />}
              </View>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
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
  processing: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  controls: { padding: spacing.lg, paddingBottom: spacing.md },
  secondaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  secondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: radius.md, paddingVertical: 12 },
  shutterOuter: { alignSelf: 'center', width: 76, height: 76, borderRadius: 38, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
});
