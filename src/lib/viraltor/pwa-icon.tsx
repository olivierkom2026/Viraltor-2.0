import { ImageResponse } from "next/og";

/**
 * Icône PWA générée côté serveur, fidèle au logo existant (src/app/icon.svg) :
 * fond dégradé bleu #2563EB → #0EA5E9, « V » blanc, point jaune.
 * Évite de versionner des PNG binaires dans le dépôt.
 */
export function viraltorIconResponse(size: number, maskable = false) {
  const pad = maskable ? size * 0.14 : 0;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #2563EB 0%, #0EA5E9 100%)",
          borderRadius: maskable ? 0 : size * 0.22,
          padding: pad,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            fontSize: size * (maskable ? 0.52 : 0.62),
            fontWeight: 800,
            color: "#FFFFFF",
            lineHeight: 1,
            fontFamily: "sans-serif",
          }}
        >
          V
          <div
            style={{
              width: size * 0.11,
              height: size * 0.11,
              borderRadius: "50%",
              background: "#FDE047",
              marginLeft: size * 0.015,
              marginTop: size * 0.045,
            }}
          />
        </div>
      </div>
    ),
    { width: size, height: size }
  );
}
