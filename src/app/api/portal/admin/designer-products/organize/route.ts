import { handle } from "@/lib/portal/http";
import { organizeProductDesignerCabinet } from "@/lib/portal/designer-products";

export async function POST(request: Request) {
  return handle(request, { staff: true, area: "designer-products" }, async ({ user }) => {
    return organizeProductDesignerCabinet(user.name || user.email);
  });
}
