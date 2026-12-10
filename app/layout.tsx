import type { Metadata } from "next";
import type { CSSProperties } from "react";
import "./globals.css";
import { AppProvider } from "@/components/app-provider";
import { AppShell } from "@/components/app-shell";
import { MuiProvider } from "@/components/mui-provider";
import { QueryProvider } from "@/components/query-provider";
import { brandColorVariables } from "@/lib/brand-colors";
import { sqlServerBackendEnabled } from "@/lib/sqlserver-backend";
export const metadata: Metadata = {
  title: "TOKIN Transport",
  description: "Vehicle and OT transportation request portal",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-scroll-behavior="smooth" style={brandColorVariables as CSSProperties}>
      <body>
        <MuiProvider>
          <QueryProvider>
            <AppProvider>
              <AppShell sqlServer={sqlServerBackendEnabled()}>{children}</AppShell>
            </AppProvider>
          </QueryProvider>
        </MuiProvider>
      </body>
    </html>
  );
}
