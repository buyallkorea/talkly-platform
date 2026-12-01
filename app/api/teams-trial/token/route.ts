import { NextResponse } from "next/server";
import { CommunicationIdentityClient } from "@azure/communication-identity";
import { getTeamsTrialAccess } from "@/lib/teams-trial";
import { verifyTestStudentMode } from "@/lib/test-classroom-mode";

export const runtime = "nodejs";

// Short-lived ACS VoIP token. No Azure connection string is ever sent to browsers.
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "올바르지 않은 요청 출처입니다." }, { status: 403 });
  }
  let body: { sessionId?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "올바르지 않은 요청입니다." }, { status: 400 }); }
  if (!body || !Number.isSafeInteger(body.sessionId) || Number(body.sessionId) <= 0) {
    return NextResponse.json({ error: "시험 수업번호가 필요합니다." }, { status: 400 });
  }
  const sessionId = Number(body.sessionId);
  const access = await getTeamsTrialAccess(sessionId);
  if (!access) {
    return NextResponse.json({ error: "시험 강의실 접근 권한이 없습니다." }, { status: 403 });
  }
  if (access.profile.role === "admin" && !(await verifyTestStudentMode(sessionId))) {
    return NextResponse.json({ error: "관리자는 테스트 학생 인증을 먼저 완료해주세요." }, { status: 403 });
  }
  const { data: room, error: roomError } = await access.admin.from("teams_trial_rooms")
    .select("session_id").eq("session_id", sessionId).maybeSingle();
  if (roomError || !room) {
    return NextResponse.json({ error: "Teams 시험 회의가 아직 설정되지 않았습니다." }, { status: 409 });
  }
  const connectionString = process.env.AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING?.trim();
  if (!connectionString) {
    return NextResponse.json({
      error: "Azure ACS 리소스 연결정보가 아직 등록되지 않았습니다. Teams 앱 입장만 사용할 수 있습니다.",
    }, { status: 503 });
  }
  try {
    const identity = new CommunicationIdentityClient(connectionString);
    const credential = await identity.createUserAndToken(["voip"], { tokenExpiresInMinutes: 60 });
    return NextResponse.json({ token: credential.token, expiresOn: credential.expiresOn }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    const failure = error as { code?: string; statusCode?: number } | null;
    console.error("[TALKLY] Azure ACS test identity issuance failed", {
      code: failure?.code, status: failure?.statusCode,
    });
    return NextResponse.json({ error: "ACS 연결 토큰 발급에 실패했습니다. Azure 리소스 및 권한을 확인해주세요." }, { status: 502 });
  }
}
