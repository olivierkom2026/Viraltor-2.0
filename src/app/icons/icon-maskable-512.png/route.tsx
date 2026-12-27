import { viraltorIconResponse } from "@/lib/viraltor/pwa-icon";

export function GET() {
  return viraltorIconResponse(512, true);
}
