import { assignmentCard } from "../../functions/_shared/audience-adaptive-card.ts";

type Handler = (request: Request) => Promise<Response>;
type Call = { path: string; method: string };
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const privateValue = "private-fixture-value";
const booking = {
  id: "booking", status: "assigned", booking_no: "REQ-1", revision_no: 1,
  request_type: "overtime", requester_name: "Requester", requester_email: "requester@example.invalid",
  using_date: "2027-02-01", start_time: "08:00", end_time: "09:00", num_passengers: 2,
  destination: privateValue, pickup_location: privateValue, purpose: privateValue,
  overtime_employees: [{ employee_id: privateValue, employee_name: privateValue, bus_stop: privateValue,
    work_description: privateValue, work_start: "08:00", work_end: "09:00", total_weekly_hours: 4, seq: 0, transport_required: true }],
  booking_passengers: [{ name: privateValue, seq: 0 }],
  vehicle_assignments: [{ notes: privateValue, manual_transport_units: [{
    unitId: "unit", licensePlate: "VAN-1", brand: "Make", vehicleType: "van",
    employeeIds: ["passenger:0",privateValue], passengerNames: [privateValue],
    contractorName: privateValue, driverName: "Driver", driverPhone: "555",
  }] }],
};
const expires = "2099-01-01T00:00:00Z";

Deno.test("requester assignment handlers enforce active GA before side effects and limit document disclosure", async () => {
  const originalFetch = globalThis.fetch;
  const originalServe = Deno.serve;
  const env = { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key,Deno.env.get(key)]));
  let handler: Handler = () => { throw new Error("Handler did not register"); };
  let profile: { role: string; is_active: boolean } | null = null;
  let type = "overtime";
  let status = "assigned";
  const calls: Call[] = [];
  const request = () => new Request("http://127.0.0.1/assignment",{ method: "POST",
    headers: { Authorization: "Bearer local-session", "content-type":"application/json" },
    body: JSON.stringify({ token: "a".repeat(40), requestId: "booking" }) });
  try {
    for (const [key,value] of Object.entries(env)) Deno.env.set(key,value);
    Object.defineProperty(Deno,"serve",{ configurable:true,value:(fn: Handler) => { handler=fn; } });
    globalThis.fetch = async (input, init) => {
      const req = new Request(input,init);
      const path = new URL(req.url).pathname;
      calls.push({ path, method: req.method });
      if (path === "/auth/v1/user") return Response.json({ id:"fake-ga",aud:"authenticated",
        user_metadata:{},app_metadata:{},created_at:"2026-12-10T00:00:00Z" });
      if (path.endsWith("/profiles")) return Response.json(profile);
      if (path.endsWith("/request_access_tokens")) return req.method === "PATCH" ? new Response(null,{status:204})
        : Response.json({id:"token-id",booking_id:"booking",revision_no:1,expires_at:expires});
      if (path.endsWith("/bookings")) return Response.json({...booking,request_type:type,status});
      throw new Error("Unexpected request: "+path);
    };
    await import("../../functions/notify-requester-assignment/index.ts");
    for (const denied of [null,{role:"admin",is_active:false},{role:"requester",is_active:true}]) {
      profile=denied;
      calls.length=0;
      const res=await handler(request());
      assert(res.status===403,"Expected forbidden, got "+res.status);
      assert(calls.length===2 && calls.every(c=>c.method==="GET") && calls[1].path.endsWith("/profiles"),
        "Denied attempt accessed booking, mutated data, or attempted delivery");
    }

    await import("../../functions/public-assignment-access/index.ts");
    const overtime=await handler(request());
    const summary=await overtime.json();
    assert(overtime.status===200 && summary.assignment.numPassengers===2,"Expected OT trip summary");
    const output=JSON.stringify(summary);
    for (const field of [privateValue,"VAN-1","555","passenger:0"]) assert(!output.includes(field),"OT disclosed "+field);
    type="outside_company";
    const outside=await (await handler(request())).json();
    const unit=outside.assignment.transportUnits[0];
    assert(unit.licensePlate==="VAN-1" && unit.employeeIds.join()==="passenger:0","Off-site assigned details lost");
    assert(!("passengerNames" in unit || "contractorName" in unit),"Operational metadata in requester unit");
    await import("../../functions/public-request-access/index.ts");
    type="overtime";
    const locked=await (await handler(request())).json();
    assert(locked.permissions.canEdit===false && !JSON.stringify(locked).includes(privateValue),
      "Read-only requester management link disclosed OT details");
    status="changes_requested";
    const editable=await (await handler(request())).json();
    assert(editable.permissions.canEdit && editable.request.overtimeEmployees[0].employeeId===privateValue,
      "Original requester cannot edit their submitted OT form");
  } finally {
    globalThis.fetch=originalFetch;
    Object.defineProperty(Deno,"serve",{configurable:true,value:originalServe});
    for (const [key,value] of Object.entries(previousEnv)) {
      if (value===undefined) Deno.env.delete(key); else Deno.env.set(key,value);
    }
  }
});

Deno.test("OT requester assignment card contains no group details", () => {
  const card=assignmentCard({requestNo:"REQ-1",requestType:"overtime",usingDate:"2027-02-01",
    startTime:"08:00",endTime:"09:00",pickupLocation:privateValue,destination:privateValue,
    vehicleLabel:privateValue,driverName:privateValue,transportUnitCount:2,
    viewUrl:"https://example.invalid/request",pdfUrl:"https://example.invalid/pdf",expiresAt:expires});
  assert(!JSON.stringify(card).includes(privateValue),"Sensitive OT assignment field in card");
});
