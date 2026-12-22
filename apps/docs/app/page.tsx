import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

export default function Page() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">
        Documentación de SIDUNEA
      </h1>
      <Card>
        <CardHeader>
          <CardTitle>Espacio de documentación</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground">
          Aquí puedes documentar los módulos, componentes y flujos del proyecto.
        </CardContent>
      </Card>
    </main>
  );
}
