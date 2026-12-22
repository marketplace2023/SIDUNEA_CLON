import { IncidentDesk } from "@/components/shell/incident-desk";
import { Inspections } from "@/components/deposit/inspections";
export default function Page() {
  return (
    <>
      <Inspections />
      <IncidentDesk kind="operativo" />
    </>
  );
}
