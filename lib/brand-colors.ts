export const brandColors = {
  orange: "#E66A36",
  deepOrange: "#C55024",
  actionHover: "#BC471F",
  gray: "#808080",
  darkGray: "#343434",
  lightGray: "#F5F5F5",
  white: "#FFFFFF",
  secondaryText: "#555555",
  success: "#157241",
  warning: "#9A4C05",
  danger: "#B42318",
} as const;

export const brandColorVariables = {
  "--brand-500": brandColors.orange,
  "--brand-600": brandColors.deepOrange,
  "--brand-700": brandColors.actionHover,
  "--neutral-400": brandColors.gray,
  "--ink": brandColors.darkGray,
  "--canvas": brandColors.lightGray,
  "--surface": brandColors.white,
  "--text-secondary": brandColors.secondaryText,
  "--success": brandColors.success,
  "--warning": brandColors.warning,
  "--danger": brandColors.danger,
};
