/*
 * The script people see first, and the starting points they can choose from.
 * Text in [square brackets] is a blank to fill in. The time check counts what is left.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  const TOUR = `0:00 to 0:15, Read along
This is your script, moving at the pace you set. Read each line as it reaches the red arrows. Words you have said turn grey. Pauses are built in, so breathe.

0:15 to 0:30, Make it yours
Press Write your script and choose a template, or paste your own words. Give each section a time. Retake spreads your sentences over it.

0:30 to 0:45, Record
Turn on your camera and press Space. Slipped up? Switch to one section at a time, and redo only that part. When every part is right, join them into one video.`;

  const TEMPLATES = [
    {
      name: 'Video resume',
      about: 'For job and internship applications.',
      text: `0:00 to 0:20, Who you are
Hi, I'm [your name]. I'm a [your year or role] at [your college or company]. I like to [the kind of work you enjoy]. Here is what I've done, and how I work.

0:20 to 1:00, Best work
The work I'm proudest of is [project name]. The problem was simple to say and hard to fix. [The problem, in plain words]. So I [what you did first]. Then I [what you did next]. The hardest part was [the hard part], and I solved it by [how you solved it]. The result: [a number or change you can prove].

1:00 to 1:30, How you work
When I get a messy problem, I start by [your first step]. For example, [a short true story]. It taught me [what you learned]. Now I always [the habit you kept].

1:30 to 2:00, Why this role
I want this role because [a specific reason about this team]. In my first month, I would [something useful you could do]. I bring [your two best strengths]. I can start [when you can start]. Thank you for watching. I'd love to talk.`
    },
    {
      name: 'Tell me about yourself',
      about: 'The first question in most interviews, in one minute.',
      text: `0:00 to 0:20, Now
I'm [your name], and I'm [what you do now]. Right now I'm working on [your current project or course]. What I enjoy most is [the part you enjoy].

0:20 to 0:40, Before
I got here by [how you started]. Along the way I [something you built or led]. That showed me that [what you learned].

0:40 to 1:00, Next
Now I'm looking for [the role or chance you want]. I want to get better at [a skill]. This is a good match because [the reason]. That's me in a minute.`
    },
    {
      name: 'Project demo',
      about: 'For hackathons, portfolios and final-year projects.',
      text: `0:00 to 0:25, The problem
[Who has the problem] lose [time, money or something else] because [the cause]. Today they [how they cope now]. We thought there had to be a better way. So we built [project name].

0:25 to 1:10, The demo
Let me show you. I start with [the starting point]. I [the first action], and it [what happens]. Now watch this part. When I [the key action], it [the impressive result]. Before, this took [the old way]. Now it takes [the new way]. And if something goes wrong, it [how it handles mistakes].

1:10 to 1:40, How it works
Under the hood, there are [number] main parts. [The first part] handles [its job]. [The second part] handles [its job]. The hardest thing to get right was [the hard part].

1:40 to 2:00, What's next
Next, we want to [the next step]. You can try it at [the link]. We're [team name]. Thanks for watching.`
    },
    {
      name: 'Class presentation',
      about: 'Three clear points in three minutes.',
      text: `0:00 to 0:25, Opening
Good [morning or afternoon]. I'm [your name], and my topic is [your topic]. Here is a question to start with. [A question your audience will care about]. By the end, you'll know the answer.

0:25 to 1:05, First point
The first thing to know is [your first point]. In simple words, [explain it as if to a friend]. Here is an example. [An example from daily life]. That matters because [why it matters].

1:05 to 1:45, Second point
That brings me to my second point. [Your second point]. The evidence comes from [your source]. It found that [what the source found]. In other words, [what that means].

1:45 to 2:25, Third point
There is one more side to this. [Your third point]. Some people disagree. They say [the other view]. I think [your answer], because [your reason].

2:25 to 3:00, Closing
So, back to my question. The answer is [your answer]. Remember three things. [First point in a few words]. [Second point in a few words]. [Third point in a few words]. Thank you. I'm happy to take questions.`
    },
    {
      name: 'College or scholarship video',
      about: 'Who you are, what you care about, what you will do with the chance.',
      text: `0:00 to 0:20, Who I am
My name is [your name], and I'm from [your town]. At home, people know me as the one who [what you are known for]. I'm applying for [the course or scholarship].

0:20 to 0:50, What I care about
I care about [your subject or cause]. It started when [the moment it began]. I couldn't stop thinking about [the question it raised]. So I [what you did about it].

0:50 to 1:10, What I've done
Since then, I have [something you did]. It wasn't easy, because [the obstacle]. I kept going, and [what came of it].

1:10 to 1:30, What I'll do next
With this chance, I will [your plan]. One day I want to [your bigger goal]. Thank you for listening to my story.`
    },
    {
      name: 'One-minute pitch',
      about: 'A startup, club or idea, in front of people who can help.',
      text: `0:00 to 0:15, The problem
[Who has the problem] struggle with [the problem]. It costs them [what it costs]. And it happens every [day, week or month].

0:15 to 0:35, The answer
We're [your name or team], and we make [what you make]. It lets people [the main benefit]. Unlike [what they use today], it [the big difference].

0:35 to 0:50, The proof
So far, we have [your best proof, with a number]. People tell us [what users say, in their words].

0:50 to 1:00, The ask
We're looking for [what you need]. If you can help, let's talk.`
    },
    {
      name: 'Short social video',
      about: 'One useful idea in 45 seconds, filmed tall.',
      shape: 'tall',
      text: `0:00 to 0:08, Hook
Most people get [the topic] wrong. Here's what works.

0:08 to 0:32, The idea
The trick is [the one idea]. First, [step one]. Then, [step two]. Last, [step three]. I tried this with [your example], and [what happened].

0:32 to 0:45, Close
Try it today, and tell me how it goes. If this helped, send it to a friend who needs it.`
    },
    {
      name: 'Blank script',
      about: 'Paste or write your own.',
      text: `0:00 to 0:30, Opening


0:30 to 1:00, Closing
`
    }
  ];

  Object.assign(globalThis.Retake, { TOUR, TEMPLATES });
})();
