import { deleteCustomerFile } from "@/lib/portal/customers";
import { handle, int } from "@/lib/portal/http";

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function DELETE(request: Request, { params }: Params) {
  return handle(request, { staff: true, area: "customers" }, async () => {
    const { id, fileId } = await params;
    await deleteCustomerFile(int(id), int(fileId));
    return {};
  });
}
