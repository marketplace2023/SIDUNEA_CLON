import type { Metadata } from "next";
import { TariffSearch } from "@/components/fiscal/tariff-search";

export const metadata: Metadata = {
  title: "Arancel de aduanas",
  description: "Consulta códigos arancelarios y la tarifa que paga cada uno.",
};
export default function Page() {
  return <TariffSearch />;
}
