import { describe,it,expect } from "vitest";
import { demoOrderCommand } from "./demo-transport-orders";
import { applyDemoPlan, demoPlanningDay } from "./demo-planning";
import { seedData, demoUsers } from "./mock-data";
import type { AppData } from "./types";
import type { OrderCommand } from "./transport-orders";

const actor = demoUsers.find(p => p.role === "admin")!;
const date = seedData.bookings.find(b => b.id === "b2")!.usingDate;
function fixture() {
  const source: AppData = {...seedData,serviceProviders:[{id:"p1",companyName:"Test provider",active:true,contactNumber:null}],
    vehicles:seedData.vehicles.map(v => ({...v,providerId:"p1"}))};
  const keys = demoPlanningDay(source,date).passengers.filter(p => p.bookingId === "b2").map(p => p.key);
  const runs = keys.map((key,i) => ({id:"trip"+i,vehicleId:source.vehicles[i].id,startTime:"10:00",endTime:"12:00",
    pickup:"Airport",destination:"Office",driverName:"",driverPhone:"",passengerKeys:[key]}));
  return applyDemoPlan(source,date,0,runs);
}
const preview: OrderCommand = {kind:"provider",action:"preview",serviceDate:date,version:1,runIds:["trip0","trip1"]};
describe("consolidated transport orders", () => {
  it("previews without writing and persists a retry-safe snapshot only after confirmation", () => {
    const data = fixture();
    const {result,records} = demoOrderCommand(data,preview,actor,demoUsers);
    expect(records).toEqual([]);
    for (const v of data.vehicles.slice(0,2)) expect(result.body).toContain(v.licensePlate);
    const cmd: OrderCommand = {...preview,action:"confirm",confirmed:true,expectedBody:result.body,expectedRecipient:result.recipient};
    expect(() => demoOrderCommand(data,{...cmd,confirmed:false},actor,demoUsers)).toThrow(/Confirmation/);
    expect(() => demoOrderCommand(data,{...cmd,expectedBody:"changed"},actor,demoUsers)).toThrow(/changed/);
    const saved = demoOrderCommand(data,cmd,actor,demoUsers);
    const after = {...data,transportOrders:saved.records};
    expect(demoOrderCommand(after,cmd,actor,demoUsers).records).toHaveLength(1);
    expect(demoOrderCommand(after,{...cmd,action:"handoff",orderId:saved.result.id!},actor,demoUsers).result.status).toBe("handed_off");
  });
  it("separates providers and limits employee notices to the verified rider", () => {
    const data = fixture();
    const mixed = {...data, vehicles:data.vehicles.map((v,i) => i === 0 ? {...v,providerId:null} : v)};
    expect(() => demoOrderCommand(mixed,preview,actor,demoUsers)).toThrow(/one service provider/);
    const cmd: OrderCommand = {...preview,kind:"employee",runIds:["trip0"],passengerKey:"b2/passenger:0"};
    const single = demoOrderCommand(data,cmd,actor,demoUsers).result;
    expect(single.body).not.toContain("Passenger 2");
    expect(() => demoOrderCommand(data,{...cmd,runIds:["trip1"],passengerKey:"b2/passenger:1"},actor,demoUsers)).toThrow(/verified account/);
    expect(() => demoOrderCommand(data,preview,demoUsers[0],demoUsers)).toThrow(/administrator/);
  });
});
