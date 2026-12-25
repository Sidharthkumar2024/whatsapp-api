import { availableCustomerPlanCheckouts } from "./customerPlanCheckout.service";
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CYCLE_PRICES, CYCLE_TERMS, LIFETIME_OFFER, cyclePlanId, selectCycleCatalog } from './customerCycleCatalog';
import { PARTNER_TIER_TERMS } from './partnerTierCatalog';
import { quoteYear, type TierPricing } from './partnerPricing';
import { customerPlanPeriodMonths, addPlanMonths } from './customerPlanUpgrade.service';
const rows=Object.entries(CYCLE_PRICES).flatMap(([name,prices])=>Object.keys(prices).map(billingCycle=>({name,billingCycle,id:cyclePlanId(name,billingCycle)})));
afterEach(() => vi.unstubAllEnvs());
describe('versioned customer billing periods',()=>{
 it('quotes the quarterly server amount and tax for exactly three months',()=>{
  vi.stubEnv("NODE_ENV","test");vi.stubEnv("RAZORPAY_KEY_ID","rzp_test_fixture");vi.stubEnv("RAZORPAY_KEY_SECRET","fixture");vi.stubEnv("RAZORPAY_WEBHOOK_SECRET","fixture");
  const plan={id:cyclePlanId("SOLO","quarterly"),name:"SOLO",billingCycle:"quarterly",priceInPaisa:CYCLE_PRICES.SOLO.quarterly};
  const offers=availableCustomerPlanCheckouts({type:"DIRECT",parentTenantId:null,status:"ACTIVE"},[plan],null,1800,new Date("2026-12-20T00:00:00Z"));
  expect(offers).toHaveLength(1);expect(offers[0]).toMatchObject({planId:plan.id,periodMonths:3,subtotalInPaisa:134900,taxInPaisa:24282,amountInPaisa:159182});
 });
 it('selects all twelve SKUs and hides historical direct offers',()=>{
  expect(selectCycleCatalog([...rows,{id:'historic',name:'PRO',billingCycle:'annual'},{id:'free',name:'STARTER',billingCycle:'monthly'}])).toHaveLength(13);
  expect(selectCycleCatalog([{id:'old',name:'PRO',billingCycle:'annual'}])).toBeNull();
 });
 it('rejects partial publication and wrong period binding',()=>{
  expect(()=>selectCycleCatalog(rows.slice(1))).toThrow();
  expect(()=>selectCycleCatalog(rows.map((r,i)=>i===0?{...r,billingCycle:'annual'}:r))).toThrow();
 });
 it('keeps the previous publication on sale until the new one is complete',()=>{
  const old=rows.map(r=>({...r,id:r.id.replace('nx261225_','nx261220_')}));
  expect(selectCycleCatalog(old)).toHaveLength(12);
  expect(selectCycleCatalog([...old,...rows])).toEqual(rows);
  expect(()=>selectCycleCatalog([...old,rows[0]])).toThrow();
 });
 it('charges less for longer periods and more for larger plans',()=>{
  const list=Object.values(CYCLE_PRICES);
  for(const p of list){expect(p.quarterly).toBeLessThan(p.monthly*3);expect(p.annual).toBeLessThan(p.quarterly*4);}
  for(let i=1;i<list.length;i++)expect(list[i].annual).toBeGreaterThan(list[i-1].annual);
 });
 it('keeps every partner price below our own yearly price',()=>{
  for(const [name,terms] of Object.entries(CYCLE_TERMS))for(const tier of PARTNER_TIER_TERMS){
   const prices={...tier.create,...tier.next} as unknown as TierPricing;
   const quote=quoteYear(prices,terms.partnerLevel,{paidCustomers:0,freeUsed:999,freeFullUsed:999,planPricePaise:terms.partnerYearlyPricePaise});
   expect(quote.chargedPaise).toBeLessThan(CYCLE_PRICES[name as keyof typeof CYCLE_PRICES].annual);
  }
 });
 it('sells the lifetime plan once, and only until the sale ends',()=>{
  vi.stubEnv("NODE_ENV","test");vi.stubEnv("RAZORPAY_KEY_ID","rzp_test_fixture");vi.stubEnv("RAZORPAY_KEY_SECRET","fixture");vi.stubEnv("RAZORPAY_WEBHOOK_SECRET","fixture");
  const sale=new Date("2026-12-26T00:00:00Z"), over=new Date("2026-12-31T18:30:00Z");
  expect(selectCycleCatalog([...rows,LIFETIME_OFFER],sale)?.map(p=>p.id)).toContain(LIFETIME_OFFER.id);
  expect(selectCycleCatalog([...rows,LIFETIME_OFFER],over)?.map(p=>p.id)).not.toContain(LIFETIME_OFFER.id);
  expect(customerPlanPeriodMonths(LIFETIME_OFFER.billingCycle)).toBe(1200);
  const direct={type:"DIRECT",parentTenantId:null,status:"ACTIVE"}, plan={...LIFETIME_OFFER};
  expect(availableCustomerPlanCheckouts(direct,[plan],null,1800,sale)).toMatchObject([{subtotalInPaisa:2500000,taxInPaisa:450000,amountInPaisa:2950000,periodMonths:1200}]);
  const owned={planId:plan.id,plan,currentPeriodEnd:addPlanMonths(sale,1200)};
  expect(availableCustomerPlanCheckouts(direct,[plan],owned,1800,sale)).toEqual([]);
 });
 it('bills a quarter as three calendar months with month-end clamping',()=>{
  expect(customerPlanPeriodMonths('quarterly')).toBe(3);
  expect(addPlanMonths(new Date('2026-11-30T10:00:00Z'),3).toISOString()).toBe('2027-02-28T10:00:00.000Z');
 });
});
