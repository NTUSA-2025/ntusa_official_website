import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { getUserGroups } from "./google-admin";
import { logger } from "./logger";
import { recordLoginEvent } from "./login-audit";

const PR_DEPT_GROUP_EMAIL = "pr-dept@ntusa.ntu.edu.tw";
const PRESIDENT_GROUP_EMAIL = "president@ntusa.ntu.edu.tw";
const INFOR_GROUP_EMAIL = "infor@ntusa.ntu.edu.tw";
type UserRole = "admin" | "reviewer" | "editor";

const REVIEWER_GROUP_EMAILS = [
  PR_DEPT_GROUP_EMAIL,
  PRESIDENT_GROUP_EMAIL,
];

export const ADDITIONAL_REVIEWER_EMAILS = [
  PRESIDENT_GROUP_EMAIL,
];

export const isReviewerUser = (email?: string | null): boolean => {
  if (!email) return false;
  const normalized = email.toLowerCase().trim();
  const envReviewers = (process.env.REVIEWER_EMAILS || "")
    .split(",")
    .map((e) => e.toLowerCase().trim())
    .filter(Boolean);
  return ADDITIONAL_REVIEWER_EMAILS.includes(normalized) || envReviewers.includes(normalized);
};

type DepartmentGroupConfig = {
  departmentId: string;
  departmentName: string;
};

const DEPARTMENT_GROUPS: Record<string, DepartmentGroupConfig> = {
  "internationalaffairs@stuco.ntu.edu.tw": {
    departmentId: "international-affairs",
    departmentName: "國際部",
  },
  "studentrights@ntusa.ntu.edu.tw": {
    departmentId: "student-rights",
    departmentName: "學權部",
  },
  "academic@ntusa.ntu.edu.tw": {
    departmentId: "academic",
    departmentName: "學術部",
  },
  "genderequality@ntusa.ntu.edu.tw": {
    departmentId: "gender-equality",
    departmentName: "性平小組",
  },
  "open.ntu@stuco.ntu.edu.tw": {
    departmentId: "open-ntu",
    departmentName: "打開台大",
  },
  "history@stuco.ntu.edu.tw": {
    departmentId: "history",
    departmentName: "會史小組",
  },
  "nativelanguage@stuco.ntu.edu.tw": {
    departmentId: "native-language",
    departmentName: "本土語言小組",
  },
  "campusplanning@stuco.ntu.edu.tw": {
    departmentId: "campus-planning",
    departmentName: "校園規劃小組",
  },
  "sustainable@ntusa.ntu.edu.tw": {
    departmentId: "sustainable",
    departmentName: "永續組",
  },
  "dept-secretariat@ntusa.ntu.edu.tw": {
    departmentId: "secretariat",
    departmentName: "秘書處",
  },
  "finance@ntusa.ntu.edu.tw": {
    departmentId: "finance",
    departmentName: "財務部",
  },
  [INFOR_GROUP_EMAIL]: {
    departmentId: "infor",
    departmentName: "資訊部",
  },
  "transitionjustice@ntusa.ntu.edu.tw": {
    departmentId: "transitional-justice",
    departmentName: "轉型正義小組",
  },
  "election-committee@ntusa.ntu.edu.tw": {
    departmentId: "election-committee",
    departmentName: "選委會",
  },
  "film@ntusa.ntu.edu.tw": {
    departmentId: "film",
    departmentName: "電影節",
  },
  "38-president@ntusa.ntu.edu.tw": {
    departmentId: "president-office",
    departmentName: "會本部",
  },
  [PRESIDENT_GROUP_EMAIL]: {
    departmentId: "president-office",
    departmentName: "會本部",
  },
  "posa@ntusa.ntu.edu.tw": {
    departmentId: "president-office",
    departmentName: "會本部",
  },
  "grading-reform@ntusa.ntu.edu.tw": {
    departmentId: "grading-reform",
    departmentName: "成績改革因應小組",
  },
  [PR_DEPT_GROUP_EMAIL]: {
    departmentId: "public-relations",
    departmentName: "公關部",
  },
};

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  // NextAuth's own errors (OAuth callback failures, JWT decode errors…). Only the code
  // and message are logged; metadata can contain provider responses or tokens.
  logger: {
    error(code, metadata) {
      const message = metadata instanceof Error ? metadata.message
        : metadata && typeof metadata === "object" && "error" in metadata && metadata.error instanceof Error ? metadata.error.message
        : undefined;
      logger.error("auth.nextauth_error", { code, message });
    },
    warn(code) {
      logger.warn("auth.nextauth_warning", { code });
    },
    debug() {},
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.NEXTAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET as string,
      style: {
        logo: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0iI0VBNDMzNSIgZD0iTTUuMjcgOS43NkE3LjA4IDcuMDggMCAwIDEgMTYuNDIgNi41TDE5LjkgM0ExMS45NyAxMS45NyAwIDAgMCAxLjI0IDYuNjVsNC4wMyAzLjExWiIvPjxwYXRoIGZpbGw9IiMzNEE4NTMiIGQ9Ik0xNi4wNCAxOC4wMUE3LjQgNy40IDAgMCAxIDEyIDE5LjFhNy4wOCA3LjA4IDAgMCAxLTYuNzItNC44MmwtNC4wNCAzLjA2QTExLjk2IDExLjk2IDAgMCAwIDEyIDI0YTExLjQgMTEuNCAwIDAgMCA3LjgzLTNsLTMuNzktMi45OVoiLz48cGF0aCBmaWxsPSIjNEE5MEUyIiBkPSJNMTkuODMgMjFjMi4yLTIuMDUgMy42Mi01LjEgMy42Mi05IDAtLjctLjEtMS40Ny0uMjctMi4xOEgxMnY0LjYzaDYuNDRhNS40IDUuNCAwIDAgMS0yLjQgMy41NmwzLjggMi45OVoiLz48cGF0aCBmaWxsPSIjRkJCQzA1IiBkPSJNNS4yOCAxNC4yN2E3LjEyIDcuMTIgMCAwIDEtLjAxLTQuNUwxLjI0IDYuNjRBMTEuOTMgMTEuOTMgMCAwIDAgMCAxMmMwIDEuOTIuNDQgMy43MyAxLjI0IDUuMzNsNC4wNC0zLjA2WiIvPjwvc3ZnPg==",
        bg: "#fff",
        text: "#000",
      },
    }),
  ],
  callbacks: {
    async redirect({ url, baseUrl }) {
      // Allows relative callback URLs
      if (url.startsWith("/")) return `${baseUrl}${url}`;
      // Allows callback URLs on the same origin
      else if (new URL(url).origin === baseUrl) return url;
      // Force https for production domain to fix proxy issues
      if (url.startsWith("http://ntusa.ntu.edu.tw")) {
        return url.replace("http://", "https://");
      }
      return baseUrl;
    },
    async signIn({ user }) {
      const isAllowedToSignIn = user.email?.endsWith("@ntusa.ntu.edu.tw");
      if (!isAllowedToSignIn) {
        await recordLoginEvent({
          result: "DENIED",
          email: user.email,
          reason: user.email ? "EMAIL_DOMAIN_NOT_ALLOWED" : "MISSING_EMAIL",
        });
      }
      return !!isAllowedToSignIn;
    },
    async jwt({ token, user, account }) {
      if (account && user && user.email) {
        const userEmail = user.email.toLowerCase().trim();
        let roleFallback = false;
        try {
          const groups = await getUserGroups(userEmail);
          let role: UserRole = "editor";
          let department: string = "一般部門";
          let isInReviewerGroup = false;
          let matchedDepartment: DepartmentGroupConfig | null = null;

          for (const group of groups) {
            const groupEmail = group.email?.toLowerCase();
            if (!groupEmail) continue;

            if (groupEmail === INFOR_GROUP_EMAIL) {
              role = "admin";
              department = DEPARTMENT_GROUPS[groupEmail].departmentName;
              break;
            }

            const mappedDepartment = DEPARTMENT_GROUPS[groupEmail];
            if (!mappedDepartment) continue;

            if (REVIEWER_GROUP_EMAILS.includes(groupEmail)) {
              isInReviewerGroup = true;
              matchedDepartment = mappedDepartment;
              continue;
            }

            if (!matchedDepartment) {
              matchedDepartment = mappedDepartment;
            }
          }

          const isDesignatedReviewer = isReviewerUser(userEmail);

          // PR department members, President's office, and designated reviewers can review (approve/reject) articles.
          if ((isInReviewerGroup || isDesignatedReviewer) && role !== "admin") {
            role = "reviewer";
          }

          if (role !== "admin") {
            if (matchedDepartment) {
              department = matchedDepartment.departmentName;
            } else if (userEmail === PRESIDENT_GROUP_EMAIL) {
              department = "會本部";
            }
          }

          token.role = role;
          token.department = department;
        } catch (error) {
          roleFallback = true;
          token.role = isReviewerUser(userEmail) ? "reviewer" : "editor";
          token.department = userEmail === PRESIDENT_GROUP_EMAIL ? "會本部" : "一般部門";
          logger.error("auth.role_resolution_failed", {
            actor: userEmail,
            fallbackRole: token.role,
            fallbackDepartment: token.department,
            error,
          });
        }
        await recordLoginEvent({
          result: "SUCCESS",
          email: userEmail,
          role: token.role,
          department: token.department,
          reason: roleFallback ? "ROLE_FALLBACK" : undefined,
        });
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.role = token.role || "editor";
        session.user.department = token.department || "一般部門";
      }
      return session;
    },
  },
  // 讓 NextAuth 知道它是在反向代理（Caddy）之後運作，
  // 強制所有 Cookie 加上 Secure / SameSite 屬性，以修正弱掃「加密的階段作業 (SSL) Cookie 中遺漏安全屬性」問題。
  cookies: (() => {
    const useSecure = process.env.NODE_ENV === "production" || process.env.NEXTAUTH_URL?.startsWith("https://");
    const prefix = useSecure ? "__Secure-" : "";
    return {
      sessionToken: {
        name: `${prefix}next-auth.session-token`,
        options: {
          httpOnly: true,
          sameSite: 'lax' as const,
          path: '/',
          secure: useSecure,
        },
      },
      csrfToken: {
        // csrfToken 在 secure 模式下使用 __Host- 前綴（要求 path=/ 且不得指定 domain）
        name: useSecure ? '__Host-next-auth.csrf-token' : 'next-auth.csrf-token',
        options: {
          httpOnly: true,
          sameSite: 'lax' as const,
          path: '/',
          secure: useSecure,
        },
      },
      callbackUrl: {
        name: `${prefix}next-auth.callback-url`,
        options: {
          httpOnly: true,
          sameSite: 'lax' as const,
          path: '/',
          secure: useSecure,
        },
      },
      pkceCodeVerifier: {
        name: 'next-auth.pkce.code_verifier',
        options: {
          httpOnly: true,
          sameSite: 'lax' as const,
          path: '/',
          secure: useSecure,
        },
      },
    };
  })()
};
