import { requireUser, readSummary, countCompletedTasks } from "./learning.js";

// This async callback runs after Firebase confirms the user is signed in.
requireUser(async function(user) {
  const message = document.getElementById("skills-message");
  try {
    const { skills, records, lessonTaskCounts } = await readSummary(user);
    const template = document.getElementById("skill-template");
    const container = document.getElementById("skills-list");
    container.innerHTML = "";
    // This synchronous callback runs once per skill document in the query result.
    // snapshot.data() gives the fields, and snapshot.id is the ID used in the lesson link.
    skills.forEach(function(snapshot) {
      const skill = snapshot.data();
      const total = lessonTaskCounts.get(skill.LessonId) ?? 0;
      const record = records[snapshot.id];
      const card = template.content.cloneNode(true);
      card.querySelector(".card-title").textContent = skill.name;
      card.querySelector(".card-text").textContent = skill.description;
      card.querySelector(".task-count").textContent = total + " tasks";
      const link = card.querySelector("a");
      link.href = "lesson.html?docID=" + snapshot.id;
      if (record) {
        link.textContent = total > 0 && countCompletedTasks(record, total) === total ? "Completed ✓" : "Continue";
      }
      container.appendChild(card);
    });
    message.textContent = "Choose a skill to start or resume your saved progress.";
    if (skills.empty) message.textContent = "No skills are available yet.";
  } catch (error) {
    message.textContent = "Could not load skills. Please refresh to try again.";
    console.error(error);
  }
});
