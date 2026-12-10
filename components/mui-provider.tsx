"use client";

import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { brandColors } from "@/lib/brand-colors";

const theme = createTheme({
  palette: {
    primary: { main: brandColors.deepOrange, dark: brandColors.actionHover, light: brandColors.orange, contrastText: brandColors.white },
    secondary: { main: brandColors.darkGray, contrastText: brandColors.white },
    info: { main: brandColors.actionHover, contrastText: brandColors.white },
    success: { main: brandColors.success, contrastText: brandColors.white },
    warning: { main: brandColors.warning, contrastText: brandColors.white },
    error: { main: brandColors.danger, contrastText: brandColors.white },
    background: { default: brandColors.lightGray, paper: brandColors.white },
    text: { primary: brandColors.darkGray, secondary: brandColors.secondaryText },
  },
  shape: { borderRadius: 4 },
  typography: {
    fontFamily: 'Inter, Sarabun, "Segoe UI", system-ui, sans-serif',
    button: { fontWeight: 600, textTransform: "none" },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: "var(--radius-md)", boxShadow: "none", minHeight: 40,
          "&.Mui-focusVisible": { outline: "2px solid var(--focus)", outlineOffset: 2 },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: "none" },
        rounded: {
          borderRadius: "var(--radius-lg)",
          borderColor: "var(--line)",
          boxShadow: "var(--shadow-card)",
        },
      },
    },
    MuiTableHead: {
      styleOverrides: {
        root: { backgroundColor: "var(--surface-2)" },
      },
    },
  },
});

export function MuiProvider({ children }: { children: React.ReactNode }) {
  return (
    <AppRouterCacheProvider>
      <ThemeProvider theme={theme}>{children}</ThemeProvider>
    </AppRouterCacheProvider>
  );
}
