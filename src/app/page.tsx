import { listGyms } from "@/lib/store";
import { SalesPitchLanding } from "@/components/SalesPitchLanding";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const gyms = listGyms();
  return <SalesPitchLanding gyms={gyms} />;
}
