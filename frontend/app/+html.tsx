// @ts-nocheck
import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function Root({ children }: PropsWithChildren) {
  // SDK 58: headNodes carries the React Native Web atomic CSS stylesheet.
  // Without this, all class-based RNW styles (layout, colors, spacing) are absent.
  // NOTE: We deliberately omit bodyNodes — it injects an asyncRoutes bundle URL that
  //       breaks client-side hydration in the web preview.
  const { headNodes } = useServerDocumentContext();

  return (
    <html lang="en" style={{ height: "100%" }}>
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
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
