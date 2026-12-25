import { gateway } from "@/lib/gateway";
export async function POST(req: Request) {
  const token = process.env.TOMATO_SERVICE_TOKEN;
  const team = req.headers.get("x-tomato-team");
  const source = req.headers.get("x-tomato-source");
  if (
    token &&
    team &&
    source &&
    ["Eval", "Refund agent", "Playground"].includes(source) &&
    req.headers.get("authorization") === "Bearer " + token
  )
    return gateway(req, { team, source });
  return gateway(req);
}
