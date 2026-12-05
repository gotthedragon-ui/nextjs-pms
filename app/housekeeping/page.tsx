import Flash from "@/components/Flash";
import HousekeepingBoard from "@/components/HousekeepingBoard";
import { requirePageUser } from "@/lib/auth";
import { getHousekeepingLiveData } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function Housekeeping({ searchParams }: { searchParams: Promise<{ msg?: string; room?: string; error?: string }> }) {
  await requirePageUser(["manager", "reception", "housekeeping"], "/housekeeping");
  const { msg, room, error } = await searchParams;
  const initialData = await getHousekeepingLiveData();

  return (
    <>
      <Flash msg={msg} room={room} error={error} />
      <HousekeepingBoard initialData={initialData} />
    </>
  );
}
