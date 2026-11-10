// @ts-nocheck
import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function Root({ children }: PropsWithChildren) {
  // SDK 58: headNodes = RNW atomic CSS; bodyNodes = React hydration script tags
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();

  return (
    <html lang="en" style={{ height: "100%" }} {...(htmlAttributes || {})}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        {/*
          Disable body scrolling on web so that ScrollView components work correctly.
          If you want to enable body scrolling, remove `ScrollViewStyleReset` and
          update the overflow value in the body style below.
        */}
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              body > div:first-child,
              #root { position: fixed !important; top: 0; left: 0; right: 0; bottom: 0; }
            `,
          }}
        />
        {/* SDK 58 required: React Native Web CSS rules injected by the SSR render */}
        {headNodes}
        {/* Icon fonts: injected here so glyphs are available before JS hydration */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @font-face {
                font-family: 'feather';
                src: url('/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf') format('truetype');
                font-display: block;
              }
              @font-face {
                font-family: 'material-community';
                src: url('/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialCommunityIcons.ttf') format('truetype');
                font-display: block;
              }
              @font-face {
                font-family: 'anticon';
                src: url('/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/AntDesign.ttf') format('truetype');
                font-display: block;
              }
            `,
          }}
        />
      </head>
      <body {...(bodyAttributes || {})}>
        {children}
        {/* SDK 58: script tags that bootstrap React hydration on the client */}
        {bodyNodes}
      </body>
    </html>
  );
}
