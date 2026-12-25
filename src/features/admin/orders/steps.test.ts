import { describe, expect, it } from "vitest";
import { nextStep, stopStep } from "./steps";

describe("moving an order for a dukan", () => {
  it("goes one step at a time and ends when it is delivered", () => {
    expect(nextStep("customer", "placed")).toBe("accepted");
    expect(nextStep("customer", "accepted")).toBe("packed");
    expect(nextStep("customer", "out_for_delivery")).toBe("delivered");
    expect(nextStep("customer", "delivered")).toBeNull();
    expect(nextStep("customer", "cancelled")).toBeNull();
  });

  it("leaves the last step of a stock order to the rider", () => {
    expect(nextStep("b2b", "new")).toBe("confirmed");
    expect(nextStep("b2b", "picking")).toBe("packed");
    expect(nextStep("b2b", "packed")).toBe("dispatched");
    expect(nextStep("b2b", "dispatched")).toBeNull();
  });

  it("refuses a new order, cancels one on its way, and leaves a finished one alone", () => {
    expect(stopStep("customer", "placed")).toBe("rejected");
    expect(stopStep("customer", "out_for_delivery")).toBe("cancelled");
    expect(stopStep("customer", "delivered")).toBeNull();
    expect(stopStep("b2b", "new")).toBe("cancelled");
    expect(stopStep("b2b", "dispatched")).toBe("cancelled");
    expect(stopStep("b2b", "delivered")).toBeNull();
  });
});
