"use client";

import { getClassroomText } from "@/lib/classroom-language";
import {

  useEffect,

  useMemo,

  useRef,

  useState,

} from "react";

import type { RealtimeChannel } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase-browser";

import ClassroomWhiteboardOverlay from "./ClassroomWhiteboardOverlay";

type AudioHotspot = {

  id: number;

  label: string;

  xPercent: number;

  yPercent: number;

  widthPercent: number;

  heightPercent: number;

  audioUrl: string;

};

type ViewerPage = {

  id: number;

  pageNumber: number;

  imageUrl: string;

  hotspots: AudioHotspot[];

};

type Props = {

  title: string;

  pages: ViewerPage[];

  textbookId: number;

  sessionId: number;

  enrollmentId: number;

  initialPageIndex: number;

  viewerRole: string;

  testStudentMode?: boolean;

};

type PageMessage = {

  sessionId: number;

  textbookId: number;

  pageIndex: number;

  pageNumber: number;

  senderId: string;

  sentAt: number;

};

const MIN_ZOOM = 60;

const MAX_ZOOM = 180;

const ZOOM_STEP = 10;

const HEARTBEAT_MS = 2500;

export default function ClassroomTextbookPanelClient({

  title,

  pages,

  textbookId,

  sessionId,

  enrollmentId,

  initialPageIndex,

  viewerRole,

  testStudentMode = false,

}: Props) {
  const ui = getClassroomText(viewerRole === "teacher");


  const isController = viewerRole === "teacher";

  const startingIndex = Math.min(Math.max(initialPageIndex, 0), Math.max(pages.length - 1, 0));

  const [currentIndex, setCurrentIndex] =

    useState(startingIndex);

  const [zoom, setZoom] =

    useState(100);

  const [showThumbnails, setShowThumbnails] =

    useState(true);

  const [compactViewport, setCompactViewport] =

    useState(false);

  const [

    playingHotspotId,

    setPlayingHotspotId,

  ] = useState<number | null>(null);

  const [

    realtimeConnected,

    setRealtimeConnected,

  ] = useState(false);

  const [supabase] =

    useState(() => createClient());

  const senderId = useMemo(

    () =>

      `viewer-${Math.random()

        .toString(36)

        .slice(2)}-${Date.now()}`,

    []

  );

  const audioRef =

    useRef<HTMLAudioElement | null>(null);

  const viewportRef =

    useRef<HTMLDivElement | null>(null);

  const channelRef =

    useRef<RealtimeChannel | null>(null);

  const subscribedRef =

    useRef(false);

  const currentIndexRef =

    useRef(startingIndex);

  const pendingSaveRef = useRef<number | null>(null);

  const savingRef = useRef(false);

  const compactInitializedRef =

    useRef(false);

  const currentPage =

    pages[currentIndex];

  function stopAudio() {

    const audio = audioRef.current;

    if (audio) {

      audio.pause();

      audio.currentTime = 0;

    }

    setPlayingHotspotId(null);

  }

  function applyPage(index: number) {

    const nextIndex = Math.min(

      Math.max(index, 0),

      pages.length - 1

    );

    stopAudio();

    currentIndexRef.current = nextIndex;

    setCurrentIndex(nextIndex);

    requestAnimationFrame(() => {

      viewportRef.current?.scrollTo({

        top: 0,

        left: 0,

        behavior: "smooth",

      });

    });

  }

  async function sendPageState(

    index: number,

    reason: string

  ) {

    if (

      !isController ||

      !subscribedRef.current ||

      !channelRef.current

    ) {

      return;

    }

    const nextIndex = Math.min(

      Math.max(index, 0),

      pages.length - 1

    );

    const page = pages[nextIndex];

    const payload: PageMessage = {

     sessionId,

     textbookId,

     pageIndex: nextIndex,

     pageNumber:

      page?.pageNumber ??

      nextIndex + 1,

     senderId,

     sentAt: Date.now(),

    };

    const result =

      await channelRef.current.send({

        type: "broadcast",

        event: "talkly-page-state",

        payload,

      });

    console.log(

      "[TALKLY TEXTBOOK] sent",

      reason,

      payload,

      result

    );

  }

  // 마지막 페이지를 순차 저장하고, 일시적인 실패에는 제한적으로 재시도합니다.
  // 교재 전환으로 컴포넌트가 사라져도 이미 시작된 fetch는 계속 실행됩니다.
  async function saveProgress() {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      while (pendingSaveRef.current !== null) {
        const index = pendingSaveRef.current;
        pendingSaveRef.current = null;
        const page = pages[index];
        if (!page) continue;

        let saved = false;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const response = await fetch("/api/classroom/textbook-progress", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                sessionId,
                enrollmentId,
                textbookId,
                pageId: page.id,
                pageNumber: page.pageNumber,
              }),
            });
            if (response.ok) {
              saved = true;
              break;
            }
            // 권한/입력/배정 오류는 재시도해도 해결되지 않습니다.
            if (response.status >= 400 && response.status < 500) {
              console.error("[TALKLY TEXTBOOK] progress rejected", response.status);
              break;
            }
            console.error("[TALKLY TEXTBOOK] progress save failed", response.status);
          } catch (error) {
            console.error("[TALKLY TEXTBOOK] progress save error", error);
          }
          if (attempt < 2) {
            await new Promise<void>((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          }
        }
        if (!saved) {
          console.error("[TALKLY TEXTBOOK] final progress could not be saved", {
            sessionId, textbookId, pageNumber: page.pageNumber,
          });
        }
      }
    } finally {
      savingRef.current = false;
    }
  }

  function moveToPage(index: number) {
    if (!isController || pages.length === 0) return;

    const nextIndex = Math.min(

      Math.max(index, 0),

      pages.length - 1

    );

    applyPage(nextIndex);

    if (isController) {

      pendingSaveRef.current = nextIndex;

      void saveProgress();

      void sendPageState(

        nextIndex,

        "page-change"

      );

    }

  }

  async function playHotspot(

    hotspot: AudioHotspot

  ) {

    try {

      let audio =

        audioRef.current;

      if (!audio) {

        audio = new Audio();

        audioRef.current = audio;

        audio.addEventListener(

          "ended",

          () =>

            setPlayingHotspotId(null)

        );

      }

      audio.pause();

      audio.src = hotspot.audioUrl;

      audio.currentTime = 0;

      setPlayingHotspotId(

        hotspot.id

      );

      await audio.play();

    } catch {

      setPlayingHotspotId(null);

    }

  }

  // An opt-in fit action: keep the existing 100%-reset Fit button and
  // the mobile 120% default unchanged until the learner chooses this.
  function fitPageToViewport() {
    const viewport = viewportRef.current;
    const image = viewport?.querySelector<HTMLImageElement>("img");
    if (!viewport || !image?.naturalWidth || !image.naturalHeight) return;

    const style = window.getComputedStyle(viewport);
    const innerWidth = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const innerHeight = viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (innerWidth <= 0 || innerHeight <= 0) return;

    // Preserve original image aspect ratio and the percentage-based hotspot positions.
    const percent = Math.max(5, Math.min(100, Math.floor(
      (innerHeight * image.naturalWidth / (innerWidth * image.naturalHeight)) * 100
    )));
    setZoom(percent);
    requestAnimationFrame(() => {
      viewport.scrollTo({ top: 0, left: 0 });
    });
  }

  function fitToScreen() {

    setZoom(100);

    requestAnimationFrame(() => {

      viewportRef.current?.scrollTo({

        top: 0,

        left: 0,

      });

    });

  }

  useEffect(() => {

    currentIndexRef.current =

      currentIndex;

  }, [currentIndex]);

  useEffect(() => {

    const channelName =

      `classroom-textbook-${sessionId}`;

    const channel =

      supabase.channel(

        channelName,

        {

          config: {

            broadcast: {

              ack: true,

              self: true,

            },

          },

        }

      );

    channelRef.current = channel;

    channel.on(

      "broadcast",

      {

        event:

          "talkly-page-state",

      },

      ({

        payload,

      }) => {

        const message =

          payload as Partial<PageMessage>;

        console.log(

          "[TALKLY TEXTBOOK] received",

          message

        );

        if (

  Number(message.sessionId) !== sessionId

) {

  return;

}

// 교재 ID가 다르면 페이지 동기화 무시

if (

  Number(message.textbookId) !== textbookId

) {

  return;

}

if (

  message.senderId === senderId

) {

  return;

}

        if (isController) {

          return;

        }

        const nextIndex =

          Number(

            message.pageIndex

          );

        if (

          Number.isInteger(

            nextIndex

          ) &&

          nextIndex >= 0 &&

          nextIndex <

            pages.length

        ) {

          applyPage(

            nextIndex

          );

        }

      }

    );

    channel.subscribe(

      (status, error) => {

        console.log(

          "[TALKLY TEXTBOOK] status",

          viewerRole,

          status,

          error ?? ""

        );

        const connected =

          status ===

          "SUBSCRIBED";

        subscribedRef.current =

          connected;

        setRealtimeConnected(

          connected

        );

        if (

          connected &&

          isController

        ) {

          void sendPageState(

            currentIndexRef.current,

            "controller-connected"

          );

        }

      }

    );

    return () => {

      subscribedRef.current =

        false;

      if (

        channelRef.current ===

        channel

      ) {

        channelRef.current =

          null;

      }

      void supabase.removeChannel(

        channel

      );

    };

  }, [

    supabase,

    sessionId,

    textbookId,

    viewerRole,

    isController,

    senderId,

    pages.length,

  ]);

  useEffect(() => {

    if (

      !isController ||

      !realtimeConnected

    ) {

      return;

    }

    const timer =

      window.setInterval(

        () => {

          void sendPageState(

            currentIndexRef.current,

            "heartbeat"

          );

        },

        HEARTBEAT_MS

      );

    return () => {

      window.clearInterval(

        timer

      );

    };

  }, [

    isController,

    realtimeConnected,

  ]);

  useEffect(() => {

    const media =

      window.matchMedia("(max-width: 900px)");

    function applyResponsiveState() {

      const compact = media.matches;

      setCompactViewport(compact);

      if (compact) {

        setShowThumbnails(false);

        if (!compactInitializedRef.current) {

          compactInitializedRef.current = true;

          setZoom((value) =>

            value === 100 ? 120 : value

          );

        }

      }

    }

    applyResponsiveState();

    media.addEventListener(

      "change",

      applyResponsiveState

    );

    return () => {

      media.removeEventListener(

        "change",

        applyResponsiveState

      );

    };

  }, []);

  useEffect(() => {

    return () => {

      audioRef.current?.pause();

    };

  }, []);

  if (!currentPage) {

    return (

      <div

        style={{

          width: "100%",

          minHeight: 0,

          display: "flex",

          alignItems: "center",

          justifyContent: "center",

          background: "#111318",

          color: "#fff",

        }}

      >{ui("표시할 교재 페이지가 없습니다.")}</div>

    );

  }

  return (

    <>

      <style>{`

        .talkly-textbook-shell {

          container-type: inline-size;

        }

        /* Keep the existing wide-desktop textbook toolbar exactly as before. */
        .talkly-textbook-fit-viewport { display: none; }
        @media (max-width: 1050px), (pointer: coarse) {
          .talkly-textbook-fit-viewport { display: inline-flex; }
        }

        @media (max-width: 900px) {

          .talkly-textbook-shell {

            font-size: 12px;

          }

        }

        .talkly-textbook-header {

          flex: 0 0 auto;

        }

        .talkly-textbook-tools {

          min-width: 0;

        }

        .talkly-textbook-body {

          flex: 1 1 auto;

          min-height: 0;

        }

        .talkly-textbook-sidebar {

          min-height: 0;

        }

        .talkly-textbook-viewport {

          min-height: 0;

        }

        .talkly-textbook-footer {

          flex: 0 0 auto;

        }

        @media (max-width: 900px) {

          .talkly-textbook-header {

            min-height: 46px !important;

            padding: 7px 8px !important;

            gap: 6px !important;

            flex-wrap: nowrap !important;

            overflow: hidden;

          }

          .talkly-textbook-title {

            max-width: 145px !important;

            font-size: 12px !important;

          }

          .talkly-textbook-tools {

            flex: 1 1 auto;

            flex-wrap: nowrap !important;

            overflow-x: auto;

            justify-content: flex-end;

            scrollbar-width: none;

          }

          .talkly-textbook-tools::-webkit-scrollbar {

            display: none;

          }

          .talkly-textbook-role {

            display: none !important;

          }

          .talkly-textbook-viewport {

            padding: 4px !important;

          }

          .talkly-textbook-footer {

            min-height: 44px !important;

            padding: 6px 8px !important;

          }

          .talkly-textbook-footer button {

            min-height: 34px !important;

            padding: 0 10px !important;

            font-size: 11px !important;

          }

        }

        @media (max-width: 600px) {

          .talkly-textbook-header {

            min-height: 42px !important;

            padding: 5px 6px !important;

          }

          .talkly-textbook-header-title-wrap {

            display: none !important;

          }

          .talkly-textbook-tools {

            width: 100%;

            justify-content: flex-start;

          }

          .talkly-textbook-tools button {

            min-height: 34px !important;

            padding: 0 10px !important;

            font-size: 10px !important;

          }

          .talkly-textbook-zoom-value {

            min-width: 40px !important;

            font-size: 11px !important;

          }

          .talkly-textbook-footer {

            min-height: 40px !important;

            padding: 4px 6px !important;

          }

        }

      `}</style>

    <div

      className="talkly-textbook-shell"

      style={{

        width: "100%",

        height: "100%",

        minHeight: 0,

        display: "flex",

        flexDirection: "column",

        background: "#111318",

        color: "#f7f7f8",

      }}

    >

      <div

        className="talkly-textbook-header"

        style={{

          minHeight: "56px",

          padding: "10px 12px",

          borderBottom:

            "1px solid rgba(255,255,255,0.09)",

          display: "flex",

          alignItems: "center",

          justifyContent:

            "space-between",

          gap: "10px",

          flexWrap: "wrap",

        }}

      >

        <div

          className="talkly-textbook-header-title-wrap"

          style={{

            minWidth: 0,

          }}

        >

          <div

            style={{

              display: "flex",

              alignItems: "center",

              gap: "7px",

            }}

          >

            <div

              style={{

                fontSize: "11px",

                opacity: 0.5,

                letterSpacing:

                  "0.08em",

              }}

            >

              TEXTBOOK

            </div>

            <span

              title={

                realtimeConnected

                  ? ui("교재 실시간 동기화 연결됨")

                  : ui("교재 실시간 동기화 연결 중")

              }

              style={{

                width: 7,

                height: 7,

                borderRadius: 999,

                background:

                  realtimeConnected

                    ? "#35d07f"

                    : "#8a8f98",

                display:

                  "inline-block",

              }}

            />

          </div>

          <div

            className="talkly-textbook-title"

            style={{

              marginTop: "3px",

              fontSize: "14px",

              fontWeight: 800,

              overflow: "hidden",

              textOverflow:

                "ellipsis",

              whiteSpace: "nowrap",

              maxWidth: "330px",

            }}

          >

            {title}

          </div>

        </div>

        <div

          className="talkly-textbook-tools"

          style={{

            display: "flex",

            alignItems: "center",

            gap: "6px",

            flexWrap: "wrap",

          }}

        >

          <span

            style={{

              padding: "5px 8px",

              borderRadius: "999px",

              background:

                isController

                  ? "rgba(53,208,127,0.12)"

                  : "rgba(79,156,255,0.12)",

              border:

                isController

                  ? "1px solid rgba(53,208,127,0.24)"

                  : "1px solid rgba(79,156,255,0.22)",

              color:

                isController

                  ? "#8ce9b8"

                  : "#9bc5ff",

              fontSize: "10px",

              fontWeight: 800,

            }}

            className="talkly-textbook-role">

            {isController

              ? `TEACHER CONTROL · ${viewerRole}`

              : `FOLLOW TEACHER · ${testStudentMode ? "test student" : viewerRole}`}

          </span>

          <button

            type="button"

            onClick={() =>

              setShowThumbnails(

                (value) =>

                  !value

              )

            }

            style={toolButton}

          >

            {compactViewport

              ? showThumbnails

                ? "Hide"

                : "Pages"

              : showThumbnails

                ? "Hide Pages"

                : "Pages"}

          </button>

          <button

            type="button"

            onClick={() =>

              setZoom((value) =>

                Math.max(

                  MIN_ZOOM,

                  value -

                    ZOOM_STEP

                )

              )

            }

            disabled={

              zoom <= MIN_ZOOM

            }

            style={toolButton}

          >

            −

          </button>

          <div

            className="talkly-textbook-zoom-value"

            style={{

              minWidth: "48px",

              textAlign: "center",

              fontSize: "12px",

              fontWeight: 800,

            }}

          >

            {zoom}%

          </div>

          <button

            type="button"

            onClick={() =>

              setZoom((value) =>

                Math.min(

                  MAX_ZOOM,

                  value +

                    ZOOM_STEP

                )

              )

            }

            disabled={

              zoom >= MAX_ZOOM

            }

            style={toolButton}

          >

            +

          </button>

          <button

            type="button"

            onClick={

              fitToScreen

            }

            style={toolButton}

          >

            Fit

          </button>

          <button
            type="button"
            className="talkly-textbook-fit-viewport"
            onClick={fitPageToViewport}
            aria-label={viewerRole === "teacher" ? "Fit page to screen" : "교재 화면에 맞춤"}
            title={viewerRole === "teacher" ? "Fit entire textbook page without changing default zoom" : "교재 한 페이지를 현재 화면 안에 맞춥니다"}
            style={toolButton}
          >
            {viewerRole === "teacher" ? "Fit screen" : "화면에 맞춤"}
          </button>

        </div>

      </div>

      <div

        className="talkly-textbook-body"

        style={{

          flex: 1,

          minHeight: 0,

          display: "grid",

          gridTemplateColumns:

            showThumbnails

              ? "92px minmax(0, 1fr)"

              : "minmax(0, 1fr)",

        }}

      >

        {showThumbnails && (

          <aside

            className="talkly-textbook-sidebar"

            style={{

              minHeight: 0,

              overflowY: "auto",

              borderRight:

                "1px solid rgba(255,255,255,0.08)",

              padding: "8px",

              background:

                "#0d0f13",

            }}

          >

            {pages.map(

              (

                page,

                index

              ) => {

                const active =

                  index ===

                  currentIndex;

                return (

                  <button

                    key={page.id}

                    type="button"

                    disabled={!isController}

                    onClick={() =>

                      moveToPage(

                        index

                      )

                    }

                    style={{

                      width: "100%",

                      padding: "5px",

                      marginBottom:

                        "7px",

                      border: active

                        ? "2px solid #4f9cff"

                        : "1px solid rgba(255,255,255,0.12)",

                      borderRadius:

                        "7px",

                      background:

                        active

                          ? "rgba(79,156,255,0.14)"

                          : "#1c1e23",

                      color: "#fff",

                      cursor:

                        "pointer",

                    }}

                  >

                    <div

                      style={{

                        aspectRatio:

                          "0.72",

                        background:

                          "#fff",

                        overflow:

                          "hidden",

                        borderRadius:

                          "4px",

                      }}

                    >

                      <img

                        src={

                          page.imageUrl

                        }

                        alt={ui(`${page.pageNumber}페이지`)}

                        loading="lazy"

                        draggable={

                          false

                        }

                        style={{

                          display:

                            "block",

                          width:

                            "100%",

                          height:

                            "100%",

                          objectFit:

                            "contain",

                        }}

                      />

                    </div>

                    <div

                      style={{

                        marginTop:

                          "4px",

                        fontSize:

                          "10px",

                        fontWeight:

                          700,

                      }}

                    >

                      {

                        page.pageNumber

                      }

                      P

                      {page.hotspots

                        .length >

                      0

                        ? " 🎧"

                        : ""}

                    </div>

                  </button>

                );

              }

            )}

          </aside>

        )}

        <div

          ref={viewportRef}

          className="talkly-textbook-viewport"

          style={{

            minWidth: 0,

            minHeight: 0,

            overflow: "auto",

            padding: "12px",

            background:

              "#181b21",

          }}

        >

          <div

            style={{

              minWidth: "100%",

              minHeight: "100%",

              display: "flex",

              justifyContent:

                "center",

              alignItems:

                "flex-start",

            }}

          >

            <div

              style={{

                position:

                  "relative",

                width: `${zoom}%`,

                maxWidth:

                  zoom <= 100

                    ? "100%"

                    : "none",

                flex: "0 0 auto",

                background:

                  "#fff",

                boxShadow:

                  "0 8px 24px rgba(0,0,0,0.3)",

              }}

            >

              <img

                src={

                  currentPage.imageUrl

                }

                alt={ui(`${title} ${currentPage.pageNumber}페이지`)}

                draggable={false}

                style={{

                  display:

                    "block",

                  width:

                    "100%",

                  height: "auto",

                  userSelect:

                    "none",

                }}

              />

              {currentPage.hotspots.map(

                (

                  hotspot

                ) => {

                  const playing =

                    hotspot.id ===

                    playingHotspotId;

                  return (

                    <div

                      key={hotspot.id}

                      style={{

                        position: "absolute",

                        left: `${hotspot.xPercent}%`,

                        top: `${hotspot.yPercent}%`,

                        width: `${hotspot.widthPercent}%`,

                        height: `${hotspot.heightPercent}%`,

                        pointerEvents: "none",

                        zIndex: 90,

                      }}

                    >

                      <button

                        type="button"

                        onPointerDown={(event) => {

                          event.stopPropagation();

                        }}

                        onClick={(event) => {

                          event.stopPropagation();

                          void playHotspot(hotspot);

                        }}

                        aria-label={ui(`${hotspot.label} 재생`)}

                        title={ui(`${hotspot.label} 재생`)}

                        style={{

                          position: "absolute",

                          right: 3,

                          top: 3,

                          width: compactViewport ? 34 : 30,

                          height: compactViewport ? 34 : 30,

                          border: "none",

                          borderRadius: 999,

                          background: playing

                            ? "#2684ff"

                            : "rgba(17,19,24,0.88)",

                          color: "#fff",

                          padding: 0,

                          cursor: "pointer",

                          zIndex: 100,

                          pointerEvents: "auto",

                          display: "inline-flex",

                          alignItems: "center",

                          justifyContent: "center",

                          fontSize: compactViewport ? 15 : 13,

                          boxShadow:

                            "0 2px 7px rgba(0,0,0,0.28)",

                          touchAction: "manipulation",

                        }}

                      >

                        {playing ? "▶" : "🔊"}

                      </button>

                    </div>

                  );

                }

              )}

              <ClassroomWhiteboardOverlay
              sessionId={sessionId}
              textbookId={textbookId}
              pageId={currentPage.id}
              pageNumber={currentPage.pageNumber}
              viewerRole={viewerRole}
              testStudentMode={testStudentMode}
/>

            </div>

          </div>

        </div>

      </div>

      <div

        className="talkly-textbook-footer"

        style={{

          minHeight: "54px",

          padding: "9px 12px",

          borderTop:

            "1px solid rgba(255,255,255,0.08)",

          background:

            "#101115",

          display: "grid",

          gridTemplateColumns:

            "1fr auto 1fr",

          gap: "10px",

          alignItems: "center",

        }}

      >

        <div>

          <button

            type="button"

            onClick={() =>

              moveToPage(

                currentIndex - 1

              )

            }

            disabled={!isController || currentIndex === 0}

            style={navButton}

          >

            ← Prev

          </button>

        </div>

        <div

          style={{

            fontSize: "13px",

            fontWeight: 800,

          }}

        >

          {currentIndex + 1} /{" "}

          {pages.length}

        </div>

        <div

          style={{

            textAlign: "right",

          }}

        >

          <button

            type="button"

            onClick={() =>

              moveToPage(

                currentIndex + 1

              )

            }

            disabled={!isController || currentIndex === pages.length - 1}

            style={navButton}

          >

            Next →

          </button>

        </div>

      </div>

    </div>

    </>

  );

}

const toolButton:

  React.CSSProperties = {

  padding: "7px 9px",

  border:

    "1px solid rgba(255,255,255,0.15)",

  borderRadius: "7px",

  background: "#202228",

  color: "#fff",

  cursor: "pointer",

  fontSize: "12px",

  fontWeight: 700,

};

const navButton:

  React.CSSProperties = {

  padding: "8px 10px",

  border:

    "1px solid rgba(255,255,255,0.16)",

  borderRadius: "7px",

  background:

    "transparent",

  color: "#fff",

  cursor: "pointer",

  fontSize: "12px",

  fontWeight: 700,

};
