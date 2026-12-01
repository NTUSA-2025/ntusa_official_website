import NextAuth from "next-auth";
import { authOptions } from "../../../../lib/auth";
import { runWithAuthRequest } from "../../../../lib/auth-request-context";

const handler = NextAuth(authOptions);

type RouteContext = { params: Promise<{ nextauth: string[] }> };

// Exposes the request id, client IP and User-Agent to the NextAuth callbacks
// for login auditing (INFOR-115); the callbacks do not receive the request.
function auditedHandler(request: Request, context: RouteContext) {
  return runWithAuthRequest(request, () => handler(request, context));
}

export { auditedHandler as GET, auditedHandler as POST };
