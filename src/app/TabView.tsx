// Renders one tab's current view. Tabs stay mounted while hidden so each keeps
// its scroll position and half-typed input.
import { memo, useMemo } from "react";
import { useHub, type Tab, type View } from "../store/hub";
import { TabCtx, type TabApi } from "./ui";
import { recordModule } from "./modules";
import { Dashboard } from "../modules/dashboard/Dashboard";
import { StudyHome } from "../modules/study/StudyHome";
import { TopicPage } from "../modules/study/TopicPage";
import { ChapterPage } from "../modules/study/ChapterPage";
import { NewChapter } from "../modules/study/NewChapter";
import { ExamHub } from "../modules/exams/ExamHub";
import { SapNotes } from "../modules/sap-notes/SapNotes";
import { Interview } from "../modules/interview/Interview";
import { Tasks } from "../modules/tasks/Tasks";
import { Journal } from "../modules/journal/Journal";
import { Books } from "../modules/books/Books";
import { Links } from "../modules/links/Links";
import { SearchApp } from "../modules/search/SearchApp";
import { Settings } from "../modules/settings/Settings";
import { RecordPage } from "../modules/records/RecordPage";

function Body({ view }: { view: View }) {
  switch (view.kind) {
    case "topic": return <TopicPage dir={view.dir} name={view.name} />;
    case "chapter": return <ChapterPage view={view} />;
    case "new-chapter": return <NewChapter topic={view.topic} />;
    case "record": return <RecordPage path={view.path} type={view.type} />;
    case "module":
      switch (view.module) {
        case "dashboard": return <Dashboard />;
        case "study": return <StudyHome />;
        case "syllabus": return <ExamHub start="syllabus" />;
        case "exams": return <ExamHub />;
        case "goals": return <ExamHub start="overview" />;
        case "sap-notes": return <SapNotes />;
        case "interview": return <Interview />;
        case "tasks": return <Tasks />;
        case "journal": return <Journal />;
        case "books": return <Books />;
        case "links": return <Links />;
        case "search": return <SearchApp />;
        case "settings": return <Settings section={view.section} />;
      }
  }
}

function parentView(v: View): View | null {
  switch (v.kind) {
    case "module": return null;
    case "record": return { kind: "module", module: recordModule(v.type) };
    case "chapter": return { kind: "topic", dir: v.dir.split("/").slice(0, 2).join("/"), name: v.topic };
    default: return { kind: "module", module: "study" };
  }
}

export const TabView = memo(function TabView({ tab, visible }: { tab: Tab; visible: boolean }) {
  const open = useHub((s) => s.open);
  const back = useHub((s) => s.back);
  // A page opened straight into a new tab still gets a Back button: it goes to its module's home.
  const vkey = JSON.stringify(tab.view);
  const parent = useMemo(() => parentView(tab.view), [vkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const api: TabApi = useMemo(
    () => ({
      tabId: tab.id,
      nav: (v) => open(v, "nav", tab.id),
      open: (v, mode = "tab") => open(v, mode, tab.id),
      back: () => (tab.history.length > 0 ? back(tab.id) : parent && open(parent, "nav", tab.id)),
      canBack: tab.history.length > 0 || !!parent,
      visible,
    }),
    [tab.id, tab.history.length, visible, open, back, parent],
  );
  return (
    <TabCtx.Provider value={api}>
      <div className="content" key={JSON.stringify(tab.view)}>
        <Body view={tab.view} />
      </div>
    </TabCtx.Provider>
  );
});
