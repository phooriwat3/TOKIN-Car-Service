# YAGEO TOKIN theme

1. Define the corporate palette in `lib/brand-colors.ts`. Publish it as root CSS variables and use it for Tailwind, MUI, and the app manifest.
2. Update the shared controls and logo sizes. Use Deep Orange for actions with white labels, light gray for secondary surfaces, and status colors for alerts and outcomes.
3. Replace remaining blue page styles and decorative gradients. Keep the existing layouts, fields, and actions.
4. Check the local desktop and mobile pages, signed request views, and interaction states. Run the existing tests, type checking, linting, and production build.

The existing logo is configured in `components/brand.tsx`. Replace `public/tokin-logo-clear.png` in place or update `BRAND_LOGO_SRC` to use a different asset. The image fits the same layout slots in the expanded sidebar, collapsed sidebar, and mobile header.

The visual references are [Uber for Business](https://www.uber.com/us/en/business/) and [Base Web](https://baseweb.design/guides/theming/).
