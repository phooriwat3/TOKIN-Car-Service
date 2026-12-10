export type OrderKind = "provider" | "employee";
export type OrderStatus = "preview" | "prepared" | "queued" | "accepted" | "failed" | "handed_off" | "retrying";

export interface OrderCommand {
  action: "preview" | "confirm" | "handoff";
  kind: OrderKind;
  serviceDate: string;
  version: number;
  runIds: string[];
  passengerKey?: string;
  orderId?: string;
  confirmed?: boolean;
  expectedBody?: string;
  expectedRecipient?: string;
}

export interface TransportOrder {
  id: string | null;
  serviceDate: string;
  version: number;
  kind: OrderKind;
  recipient: string;
  status: OrderStatus;
  createdAt: string | null;
  body: string;
  runIds: string[];
}

export interface DemoOrderRecord extends TransportOrder {
  selection: string;
  providerId: string | null;
  createdBy: string;
  handedOffAt?: string;
  handedOffBy?: string;
}
