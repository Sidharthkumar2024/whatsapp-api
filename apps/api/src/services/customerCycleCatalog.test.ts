import { availableCustomerPlanCheckouts } from "./customerPlanCheckout.service";
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CYCLE_PRICES, cyclePlanId, selectCycleCatalog } from './customerCycleCatalog';
import { customerPlanPeriodMonths, addPlanMonths } from './customerPlanUpgrade.service';
const rows=Object.entries(CYCLE_PRICES).flatMap(([name,prices])=>Object.keys(prices).map(billingCycle=>({name,billingCycle,id:cyclePlanId(name,billingCycle)})));
afterEach(() => vi.unstubAllEnvs());
describe('versioned customer billing periods',()=>{
 it('quotes the quarterly server amount and tax for exactly three months',()=>{
  vi.stubEnv("NODE_ENV","test");vi.stubEnv("RAZORPAY_KEY_ID","rzp_test_fixture");vi.stubEnv("RAZORPAY_KEY_SECRET","fixture");vi.stubEnv("RAZORPAY_WEBHOOK_SECRET","fixture");
  const plan={id:cyclePlanId("SOLO","quarterly"),name:"SOLO",billingCycle:"quarterly",priceInPaisa:CYCLE_PRICES.SOLO.quarterly};
  const offers=availableCustomerPlanCheckouts({type:"DIRECT",parentTenantId:null,status:"ACTIVE"},[plan],null,1800,new Date("2026-12-20T00:00:00Z"));
  expect(offers).toHaveLength(1);expect(offers[0]).toMatchObject({planId:plan.id,periodMonths:3,subtotalInPaisa:213750,taxInPaisa:38475,amountInPaisa:252225});
 });
 it('selects all twelve SKUs and hides historical direct offers',()=>{
  expect(selectCycleCatalog([...rows,{id:'historic',name:'PRO',billingCycle:'annual'},{id:'free',name:'STARTER',billingCycle:'monthly'}])).toHaveLength(13);
  expect(selectCycleCatalog([{id:'old',name:'PRO',billingCycle:'annual'}])).toBeNull();
 });
 it('rejects partial publication and wrong period binding',()=>{
  expect(()=>selectCycleCatalog(rows.slice(1))).toThrow();
  expect(()=>selectCycleCatalog(rows.map((r,i)=>i===0?{...r,billingCycle:'annual'}:r))).toThrow();
 });
 it('uses exact half prices including fractional rupees',()=>{
  expect(CYCLE_PRICES.SOLO.quarterly).toBe(427500/2);
  expect(CYCLE_PRICES.PRO.quarterly).toBe(2593500/2);
  expect(CYCLE_PRICES.PRO_PLUS.annual).toBe(48600000/2);
 });
 it('bills a quarter as three calendar months with month-end clamping',()=>{
  expect(customerPlanPeriodMonths('quarterly')).toBe(3);
  expect(addPlanMonths(new Date('2026-11-30T10:00:00Z'),3).toISOString()).toBe('2027-02-28T10:00:00.000Z');
 });
});
