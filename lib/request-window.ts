export const OT_REQUEST_START = "08:00";
export const OT_NORMAL_REQUEST_CUTOFF = "15:30";
export const OT_REQUEST_END = "16:00";

export function bangkokTime(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function isOtRequestWindowOpen(date = new Date()) {
  const time = bangkokTime(date);
  return time >= OT_REQUEST_START && time < OT_REQUEST_END;
}

export interface CutoffCountdown {
  isBeforeCutoff: boolean;
  isPastFinalCutoff: boolean;
  remainingMinutes: number;
  remainingHours: number;
  formattedText: string;
}

export function getOtCutoffCountdown(date = new Date(), language: "en" | "th" = "th"): CutoffCountdown {
  const timeStr = bangkokTime(date);
  const [currentH, currentM] = timeStr.split(":").map(Number);
  const currentTotal = currentH * 60 + currentM;

  const [normalH, normalM] = OT_NORMAL_REQUEST_CUTOFF.split(":").map(Number);
  const normalTotal = normalH * 60 + normalM;

  const [endH, endM] = OT_REQUEST_END.split(":").map(Number);
  const endTotal = endH * 60 + endM;

  if (currentTotal < normalTotal) {
    const diff = normalTotal - currentTotal;
    const hours = Math.floor(diff / 60);
    const mins = diff % 60;
    const duration = [hours && `${hours} hour${hours === 1 ? "" : "s"}`, mins && `${mins} minute${mins === 1 ? "" : "s"}`].filter(Boolean).join(" ");
    const formattedText = language === "en"
      ? `${duration} remaining before the standard cutoff (${OT_NORMAL_REQUEST_CUTOFF})`
      : `เหลือเวลาอีก ${hours ? `${hours} ชั่วโมง ` : ""}${mins} นาที ก่อนตัดรอบปกติ (${OT_NORMAL_REQUEST_CUTOFF} น.)`;

    return {
      isBeforeCutoff: true,
      isPastFinalCutoff: false,
      remainingMinutes: diff,
      remainingHours: hours,
      formattedText,
    };
  }

  if (currentTotal < endTotal) {
    const diff = endTotal - currentTotal;
    return {
      isBeforeCutoff: false,
      isPastFinalCutoff: false,
      remainingMinutes: diff,
      remainingHours: 0,
      formattedText: language === "en"
        ? `The standard cutoff has passed. Booking closes at ${OT_REQUEST_END}.`
        : `เลยเวลาตัดรอบปกติแล้ว ปิดรับคำขอเวลา ${OT_REQUEST_END} น.`,
    };
  }

  return {
    isBeforeCutoff: false,
    isPastFinalCutoff: true,
    remainingMinutes: 0,
    remainingHours: 0,
    formattedText: language === "en" ? `Today’s booking window closed at ${OT_REQUEST_END}.` : `ปิดรับคำขอจัดรถ OT สำหรับวันนี้แล้ว (สิ้นสุดรอบ 16:00 น.)`,
  };
}
