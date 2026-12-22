import { Workspace } from "@/components/shell/workspace";
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Workspace>{children}</Workspace>;
}
