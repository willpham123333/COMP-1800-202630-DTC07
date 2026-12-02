import { db } from "./firebaseAPI.js";
import { doc, getDoc } from "firebase/firestore";
import { requireUser, startSkill, completeTask, finishSkill, passQuiz, loadLesson, countCompletedTasks } from "./learning.js";

const params = new URL(window.location.href).searchParams;
const skillId = params.get("docID");
console.log(skillId)
const message = document.getElementById("lesson-message");
const quizForm = document.getElementById("quiz");
let saving = false;
let quizTimeout;

function validQuiz(quiz) {
  return typeof quiz?.question === "string" && quiz.question.trim() &&
    Array.isArray(quiz.options) && quiz.options.length >= 2 &&
    quiz.options.every(option => typeof option === "string" && option.trim()) &&
    Number.isInteger(quiz.answer) && quiz.answer >= 0 && quiz.answer < quiz.options.length;
}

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
            user, skillId, taskId, stepTitle || stepDescription, tasks.length, validQuiz(lesson.quiz)
          );

          sessionStorage.removeItem(activeTaskKey);
          message.textContent = "Progress saved. Complete the tasks in order at your own pace.";
          displayTasks(updatedProgress, lesson, user);
          displayProgress(updatedProgress, lesson);
          displayQuiz(updatedProgress, lesson, user);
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

  if (progress.completedAt) {
    document.getElementById("skill-badge").classList.remove("d-none");
  } else {
    document.getElementById("skill-badge").classList.add("d-none");
  }
}

function displayQuiz(progress, lesson, user) {
  clearTimeout(quizTimeout);
  const quiz = lesson.quiz;
  const total = lesson.Steps?.length ?? 0;
  quizForm.hidden = !validQuiz(quiz) || !!progress.completedAt ||
    total === 0 || countCompletedTasks(progress, total) !== total;
  if (quizForm.hidden) return;

  const options = document.getElementById("quiz-options");
  const template = document.getElementById("quiz-option");
  const feedback = document.getElementById("quiz-feedback");
  const submit = quizForm.querySelector("button");
  document.getElementById("quiz-question").textContent = quiz.question;
  options.replaceChildren();
  quiz.options.forEach((option, index) => {
    const choice = template.content.cloneNode(true);
    choice.querySelector("input").value = index;
    choice.querySelector("span").textContent = option;
    options.appendChild(choice);
  });
  feedback.textContent = "";
  submit.disabled = false;

  quizForm.onsubmit = async function(event) {
    event.preventDefault();
    if (saving || submit.disabled || quizForm.hidden) return;
    const selected = options.querySelector("input:checked");
    if (!selected) return;

    submit.disabled = true;
    if (Number(selected.value) !== quiz.answer) {
      feedback.textContent = "Not quite, try again";
      quizTimeout = setTimeout(() => { submit.disabled = false; }, 3000);
      return;
    }

    saving = true;
    submit.textContent = "Saving…";
    feedback.textContent = "";
    try {
      const updatedProgress = await passQuiz(user, skillId, total);
      displayProgress(updatedProgress, lesson);
      displayQuiz(updatedProgress, lesson, user);
    } catch (error) {
      feedback.textContent = "Could not save your quiz result. Please try again.";
      console.error(error);
    } finally {
      saving = false;
      submit.disabled = false;
      submit.textContent = "Submit";
    }
  };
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
    let progress = await startSkill(user, skillId, {
      name: lesson.Title,
      description: lesson.description,
      difficulty: lesson.difficulty,
      duration: lesson.duration
    });
    const total = lesson.Steps?.length ?? 0;
    if (!progress.completedAt && !validQuiz(lesson.quiz) && total > 0 && countCompletedTasks(progress, total) === total) {
      progress = await finishSkill(user, skillId, total);
    }
    message.textContent = "Progress saved. Complete the tasks in order at your own pace.";
    displayTasks(progress, lesson, user);
    displayProgress(progress, lesson);
    displayQuiz(progress, lesson, user);
  } catch (error) {
    message.textContent = "Could not load your saved progress. Please refresh to try again.";
    console.error(error);
  }
});
