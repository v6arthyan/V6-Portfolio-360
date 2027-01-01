import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";

export const metadata = { title: "V6 Portfolio 360 | Review workspace" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <MantineProvider
          forceColorScheme="light"
          theme={{
            // Keep the existing indigo token used by review steps, but use
            // V6 navy for readable labels, icons and standard actions.
            primaryColor: "indigo",
            colors: {
              indigo: ["#edf4fa", "#d9e7f3", "#b6cde2", "#8eafcc", "#628caf", "#416b96", "#173b62", "#102946", "#0e233c", "#09192d"],
              // Retain bright orange accents; darken action shades for white text.
              orange: ["#fff4e6", "#ffe8cc", "#ffd8a8", "#ffc078", "#ffa94d", "#ff922b", "#fd7e14", "#b84600", "#963800", "#7c2e00"],
              // Destructive secondary actions must remain distinguishable.
              red: ["#fff5f5", "#ffe3e3", "#ffc9c9", "#ffa8a8", "#ff8787", "#ff6b6b", "#b42318", "#981b14", "#801812", "#69120f"],
            },
            defaultRadius: "md",
            headings: { fontFamily: "inherit" },
          }}
        >
          <style>{`
            /* Keep secondary actions identifiable even on very pale surfaces.
               Header actions already use white text on navy. */
            .mantine-Button-root[data-variant="light"]:not(:disabled):not([data-disabled]) {
              border-color: currentColor;
            }
            .mantine-Button-root:is(:disabled, [data-disabled]):not([data-loading]) {
              color: #475569;
              background-color: #e2e8f0;
              border-color: #a0aec0;
            }
            /* Two-tone focus ring works on both light content and navy header. */
            button.mantine-UnstyledButton-root:focus-visible {
              outline: 2px solid #173b62;
              outline-offset: 2px;
              box-shadow: 0 0 0 2px #fff;
            }
          `}</style>
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
