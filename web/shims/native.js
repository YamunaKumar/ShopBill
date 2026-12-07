// Browser stand-ins for phone-only libraries. The camera scanners have their own .web.js screens
// (src/Scanner.web.js, src/OcrScanner.web.js); these only keep imports working.
import React from 'react';
import { View } from 'react-native';

// @react-native-ml-kit/text-recognition
export const TextRecognition = {
  recognize: async () => { throw new Error('Reading text from a photo works in the phone app.'); },
};

// react-native-vision-camera
export const Camera = () => null;
Camera.getCameraPermissionStatus = () => 'denied';
Camera.requestCameraPermission = async () => 'denied';
export const useCameraDevice = () => null;
export const useCodeScanner = () => null;

// react-native-webview: the HTML in a frame (the invoice view)
export function WebView({ source, style }) {
  return (
    <View style={[{ flex: 1 }, style]}>
      {React.createElement('iframe', {
        srcDoc: (source && source.html) || '',
        title: 'Invoice',
        style: { border: 0, width: '100%', height: '100%', flex: 1, background: '#EEF2F0' },
      })}
    </View>
  );
}
