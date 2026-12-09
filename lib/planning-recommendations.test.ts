import { describe, it, expect } from "vitest";
import { recommendRuns, type PlanningEvidence } from "./planning-recommendations";
import type { PlanningDay, PlanningPassenger } from "./transport-planning";

const rider = (key: string, destination = "Bang Na", startTime = "08:00", pickup = "Office"): PlanningPassenger =>
  ({key, bookingId:key, bookingNo:key, name:key, pickup, destination,startTime,endTime:"10:00"});
const day = (passengers: PlanningPassenger[]): PlanningDay => ({passengers,runs:[],busy:[],serviceDate:"2026-12-09",version:0});
const vehicles = ["A","B","C"].map(id => ({id,licensePlate:id,active:true,capacity:5}));
const evidence: PlanningEvidence = {history:[{vehicleId:"B",pickup:"Office",destination:"Bang Na",count:3}],routes:[]};

describe("planning recommendations", () => {
  it("ranks available route history for compatible passengers and explains the evidence", () => {
    const board = day(Array.from({length:5},(_,i) => rider(String(i))));
    const [pick] = recommendRuns(board,[],vehicles,evidence);
    expect(pick.vehicleId).toBe("B");
    expect(pick.passengerKeys).toHaveLength(5);
    expect(pick.reason).toContain("3 past trips");
    expect(board.runs).toEqual([]);
  });
  it("respects vehicle availability, adjacent windows and capacity when splitting", () => {
    const board = day(Array.from({length:7},(_,i) => rider(String(i))));
    board.busy.push({vehicleId:null,licensePlate:"B",driverName:"",startTime:"09:59",endTime:"11:00"},
      {vehicleId:"A",licensePlate:"A",driverName:"",startTime:"10:00",endTime:"12:00"});
    const result = recommendRuns(board,[],vehicles,evidence);
    expect(result.map(p => [p.vehicleId,p.passengerKeys.length])).toEqual([["A",5],["C",2]]);
    expect(new Set(result.flatMap(p => p.passengerKeys)).size).toBe(7);
  });
  it("combines different stops only for a verified pair from the same pickup", () => {
    const board = day([rider("1"),rider("2","Warehouse","08:25"),rider("3","Warehouse","08:25","Factory")]);
    const verified = {...evidence,routes:[{pickup:"Office",destinationA:"Warehouse",destinationB:"Bang Na"}]};
    expect(recommendRuns(board,[],vehicles,evidence)[0].passengerKeys).toEqual(["1"]);
    const [group] = recommendRuns(board,[],vehicles,verified);
    expect(group.passengerKeys).toEqual(["1","2"]);
    expect(group.startTime).toBe("08:25");
    expect(group.reason).toContain("Verified compatible stops");
  });
  it("never guesses nearby routes or groups departures beyond the 30-minute window", () => {
    const board = day([rider("a"),rider("b","Bang Na North"),rider("c","Bang Na","08:31"),rider("d","")]);
    expect(recommendRuns(board,[],vehicles,evidence).map(s => s.passengerKeys)).toEqual([["a"],["b"],["c"]]);
  });
});
