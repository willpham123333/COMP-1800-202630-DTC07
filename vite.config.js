export default {
  build: {
    rollupOptions: {
      input: {
        index: "index.html", skills: "skill.html",
        lesson: "lesson.html", progress: "progress.html", profile: "profile.html",
        login: "login.html", signup: "signup.html"
      }
    }
  }
};
