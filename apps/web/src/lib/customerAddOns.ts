export const CUSTOMER_ADD_ONS_ENDPOINT = "/api/v1/pricing/add-ons";
export const CUSTOMER_ADD_ON_REQUEST_PARAM = "addOn";

export interface CustomerAddOn {
  key: string;
  name: string;
  description: string;
  priceInPaisa: number;
  priceIncludesTax?: boolean;
}
