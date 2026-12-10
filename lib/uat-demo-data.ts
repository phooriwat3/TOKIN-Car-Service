import { getBangkokDateString } from "./date-format";
import { applyDemoPlan } from "./demo-planning";
import type { AppData, Booking } from "./types";

export function withUatDemoData(seed: AppData, now = new Date()): AppData {
  const day = getBangkokDateString(now);
  const nextDay = getBangkokDateString(new Date(now.getTime() + 86_400_000));
  const destination = "Bang Na supplier campus";
  const pickup = "TOKIN Main Office";
  const createdAt = now.toISOString();
  const provider = { id: "uat-eastern", companyName: "UAT Eastern Shuttle", contactNumber: null, active: true };
  const van = { id: "uat-van", licensePlate: "UAT-VAN-01", brand: "Toyota", model: "Commuter",
    type: "van", capacity: 8, color: "Silver", active: true, ownership: "regular_hire", providerId: provider.id } as const;
  const car = { id: "uat-car", licensePlate: "UAT-CAR-01", brand: "Toyota", model: "Corolla",
    type: "car", capacity: 3, color: "White", active: true, ownership: "company" } as const;
  const trip: Omit<Booking, "id" | "bookingNo" | "status"> = {
    requesterId: "u-req", requesterName: "Narin Srisuk", requesterEmployeeId: "E1042",
    requesterEmail: "narin@tokin.example", department: "Engineering", requestType: "outside_company",
    approverId: "u-app", approverName: "Pimchanok Arun", approverEmail: "pimchanok@tokin.example",
    category: "business_trip", usingDate: day, pickupLocation: pickup, destination,
    startTime: "09:00", endTime: "11:00", purpose: "Inspect a supplier line before the afternoon shift",
    numPassengers: 1, passengerList: [], meetingPoint: "front_area", vehicleTypePref: "any",
    driverRequired: true, afterHours: false, overtimeTransport: false, createdAt,
  };
  const bookings: Booking[] = [
    { ...trip, id: "uat-pooled-1", bookingNo: "UAT-001", status: "approved" },
    { ...trip, id: "uat-pooled-2", bookingNo: "UAT-002", status: "approved",
      requesterId: "uat-req-quality", requesterName: "Arisa Tan",
      requesterEmail: "arisa@tokin.example", requesterEmployeeId: "UAT-2041",
      department: "Quality", purpose: "Collect inspection samples", numPassengers: 2,
      passengerList: ["Arisa Tan", "Krit Hansa"] },
    { ...trip, id: "uat-unassigned", bookingNo: "UAT-003", status: "approved",
      startTime: "10:00", destination: "Lat Krabang calibration lab", purpose: "Drop off measuring equipment" },
    { ...trip, id: "uat-approval", bookingNo: "UAT-004", status: "pending_approval",
      usingDate: nextDay, purpose: "Approve the maintenance visit or request a revised departure time" },
    { ...trip, id: "uat-changes", bookingNo: "UAT-005", status: "changes_requested", usingDate: nextDay,
      approval: { action: "changes_requested", comments: "Move departure to 10:30 so Quality can join.",
        actedAt: createdAt, approverName: "Pimchanok Arun" } },
    { ...trip, id: "uat-ot", bookingNo: "UAT-006", requestType: "overtime", category: "overtime_transport",
      status: "pending_ot_verification", otVerificationStatus: "pending", otVerificationMode: "tiger_space",
      overtimeTransport: true, afterHours: true, sourceSystem: "tiger_space", sourceReference: "UAT-TS-006",
      startTime: "17:20", endTime: "20:00", destination: "Bang Na Km.5", purpose: "Line restart after planned maintenance",
      overtimeEmployees: [
        { employeeId: "E1042", employeeName: "Narin Srisuk", employeeEmail: "narin@tokin.example",
          workDescription: "Restart and test line", workStart: "17:20", workEnd: "20:00",
          totalWeeklyHours: 10, transportRequired: true, busStop: "Bang Na Km.5" },
        { employeeId: "UAT-1043", employeeName: "Mali Inthara", employeeEmail: "mali@tokin.example",
          workDescription: "Record test results", workStart: "17:20", workEnd: "20:00",
          totalWeeklyHours: 8, transportRequired: false, busStop: "" },
      ] },
  ];

  const data = {
    ...seed,
    bookings: [...bookings, ...seed.bookings],
    serviceProviders: [provider],
    vehicles: [...seed.vehicles, van, car],
  };
  return applyDemoPlan(data, day, 0, [{
    id: "uat-supplier-shuttle", vehicleId: van.id, pickup, destination,
    startTime: "09:00", endTime: "11:00", driverName: "Mali W.", driverPhone: "",
    passengerKeys: ["uat-pooled-1/passenger:0", "uat-pooled-2/passenger:0", "uat-pooled-2/passenger:1"],
  }]);
}
