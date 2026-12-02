import { db } from "./firebaseAPI.js";
import { doc, getDoc } from "firebase/firestore";
import { requireUser, startSkill, completeTask, loadLesson, countCompletedTasks } from "./learning.js";

const params = new URL(window.location.href).searchParams;
const skillId = params.get("docID");
console.log(skillId)
const message = document.getElementById("lesson-message");
let saving = false;

function displayTasks(progress, lesson, user) {
  const completed = progress.completedTasks || [];
  const tasks = lesson.Steps ?? [];
  const container = document.getElementById("task-list");
  const template = document.getElementById("task-template");
  const activeTaskKey = `lesson:${user.uid}:${skillId}:activeTask`;
  const activeTask = sessionStorage.getItem(activeTaskKey);

  container.innerHTML = "";

  for (let i = 0; i < tasks.length; i++) {
    const step = tasks[i];
    const stepTitle = step?.title?.trim();
    const stepDescription = typeof step === "string" ? step : (step?.description ?? "");
    const taskId = "task-" + (i + 1);
    let started = activeTask === taskId;
    const card = template.content.cloneNode(true);

    card.querySelector(".task-title").textContent = stepTitle || `Step ${i + 1}`;

    const description = card.querySelector(".task-description");
    const button = card.querySelector("button");

    description.textContent = stepDescription;
    description.classList.add("d-none");
    button.textContent = "Start Task";

    if (completed.includes(taskId)) {
      button.textContent = "Completed";
      button.disabled = true;
      description.classList.remove("d-none");
    } else if (!isUnlocked(i, completed)) {
      button.textContent = "Locked";
      button.disabled = true;
    } else if (started) {
      description.classList.remove("d-none");
      button.textContent = "Complete Task";
    }

    button.addEventListener("click", async function() {
      if (saving) return;
      if (!started) {
        sessionStorage.setItem(activeTaskKey, taskId);
        started = true;
        description.classList.remove("d-none");
        button.textContent = "Complete Task";
      } else {
        saving = true;
        button.disabled = true;
        button.textContent = "Saving…";
        try {
          const updatedProgress = await completeTask(
            user, skillId, taskId, stepTitle || stepDescription, tasks.length
          );

          sessionStorage.removeItem(activeTaskKey);
          message.textContent = "Progress saved. Complete the tasks in order at your own pace.";
          displayTasks(updatedProgress, lesson, user);
          displayProgress(updatedProgress, lesson);
        } catch (error) {
          button.disabled = false;
          button.textContent = "Complete Task";
          message.textContent = "Could not save your progress. Please try again.";
          console.error(error);
        } finally {
          saving = false;
        }
      }
    });

    container.appendChild(card);
  }
}
function displayProgress(progress, lesson) {
  const total = lesson.Steps?.length ?? 0;
  const completed = countCompletedTasks(progress, total);
  const percent = total ? completed / total * 100 : 0;

  document.getElementById("lesson-progress").textContent =
    `${completed} of ${total} tasks complete`;

  document.getElementById("lesson-bar").style.width = percent + "%";

  if (total > 0 && completed === total) {
    document.getElementById("skill-badge").classList.remove("d-none");
  } else {
    document.getElementById("skill-badge").classList.add("d-none");
  }
}

function isUnlocked(index, completed) {
  if (index === 0) {
    return true;
  }

  return completed.includes("task-" + index);
}

requireUser(async function(user) {
  if (!skillId) {
    message.textContent = "Choose an available skill from the Skills page.";
    return;
  }
  try {
    const snapshot = await getDoc(doc(db, "skills", skillId));
    const skill = snapshot.data();

    if (!skill) {
      message.textContent = "This skill could not be found.";
      return;
    }

    if (!skill.LessonId) {
      message.textContent = "This skill does not have a lesson yet.";
      return;
    }

    const lesson = await loadLesson(skill.LessonId);

    if (!lesson) {
      message.textContent = "The lesson for this skill could not be found.";
      return;
    }
    document.getElementById("lesson-name").textContent = lesson.Title;
    document.getElementById("lesson-description").textContent = lesson.description;
    const progress = await startSkill(user, skillId, {
      name: lesson.Title,
      description: lesson.description,
      difficulty: lesson.difficulty,
      duration: lesson.duration
    });
    message.textContent = "Progress saved. Complete the tasks in order at your own pace.";
    displayTasks(progress, lesson, user);
    displayProgress(progress, lesson);
  } catch (error) {
    message.textContent = "Could not load your saved progress. Please refresh to try again.";
    console.error(error);
  }
});
