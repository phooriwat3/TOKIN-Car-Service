export interface PlanningPassenger {
  key: string;
  bookingId: string;
  bookingNo: string;
  name: string;
  pickup: string;
  destination: string;
  startTime: string;
  endTime: string;
}

export interface PlanningRun {
  id: string;
  vehicleId: string;
  startTime: string;
  endTime: string;
  pickup: string;
  destination: string;
  driverName: string;
  driverPhone: string;
  passengerKeys: string[];
}

export interface BusySlot {
  vehicleId: string | null;
  licensePlate: string;
  driverName: string;
  startTime: string;
  endTime: string;
}

export interface PlanningDay {
  serviceDate: string;
  version: number;
  passengers: PlanningPassenger[];
  runs: PlanningRun[];
  busy: BusySlot[];
}
