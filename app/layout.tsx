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
            primaryColor: "indigo",
            defaultRadius: "md",
            headings: { fontFamily: "inherit" },
          }}
        >
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
