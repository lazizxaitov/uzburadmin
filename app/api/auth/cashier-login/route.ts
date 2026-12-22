import { loginStaff } from "@/lib/auth";

export const runtime = "nodejs";

export function POST(request: Request) {
  return loginStaff(request, "cashier");
}
