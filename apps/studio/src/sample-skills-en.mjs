// 仅供示例上架。下载正文保留在服务端，浏览器中的示例词表只含可公开的商品信息。
export const methods = {
  'sample-refactor': {
    problem: 'The code is getting harder to change, but refactoring could delay delivery.',
    signals: [
      'Changes to the same code repeatedly break other modules.',
      'New team members need more than a day to understand a module.',
      'Test coverage is too thin to support a safe change.'
    ],
    method: 'Use the change history and defect log to identify hotspots. Only refactor code you know you will change in the next three months. Protect each step with tests so you can roll back safely.',
    limits: 'Exclude systems nearing retirement and core transaction code with no test coverage.'
  },
  'sample-risk': {
    problem: 'An early-stage startup faces several risks, and it is unclear which matters most.',
    signals: [
      'Have the founders solved a difficult problem together?',
      'Do customers pay full price?',
      'Can you test the key assumptions within three months?'
    ],
    method: 'List three to five assumptions that all need to hold for the startup to succeed. Rank them by the cost of disproving each one, starting with the cheapest to test.',
    limits: 'This approach does not apply to companies with stable revenue whose main risk is execution.'
  },
  'sample-design': {
    problem: 'A page looks fine, yet users leave without taking action.',
    signals: [
      'Does one primary action stand out on the first screen?',
      'Do the first words people see match the language they use?',
      'Can people retrace their steps after an error?'
    ],
    method: 'Walk through the first impression, the first action and the first error. Ask one question at each point.',
    limits: 'This walkthrough cannot replace user testing. Exclude advanced features of specialist tools.'
  },
  'sample-sales': {
    problem: 'A prospect keeps saying they need more time. Should you follow up or let it go?',
    signals: [
      'Has the prospect suggested a next step?',
      'Has the decision-maker taken part in the conversation?',
      'Are the objections specific or vague?'
    ],
    method: 'If the prospect goes two meetings in a row without suggesting a next step, stop pitching. Share a useful resource that is unrelated to closing the sale.',
    limits: 'Skip this rule if the prospect has already committed to a budget and a timeline.'
  }
}

export const guides = {
  '用户访谈提纲与追问清单': {
    filename: 'user-interviews.md',
    text: `# User interviews and follow-up questions

Use this guide to check whether a problem is real before you have a product, or while you only have a prototype.

## Before the interview

- Invite people who have encountered the problem in the past 30 days. General interest alone is a weak signal.
- Write down the one assumption you are most afraid of getting wrong. Build the interview around it.

## A 40-minute interview

1. When did you last run into this problem? What were you doing at the time?
2. How did you deal with it? What tools did you use, and who helped you?
3. What frustrated you about that solution? How much extra time or money did it cost you?
4. What else did you try? Why did you stop using it?
5. If this problem went away tomorrow, what would change about your work?

## 12 follow-up questions

- Can you walk me through that particular incident?
- What happened next?
- When you say it was a hassle, what do you mean?
- Who else was involved? What did they think?
- How long did it take that time?
- What kept you from switching to another approach?
- How did you make the final decision?
- If you did it again, what would you change?
- How often does this happen?
- Have you ever paid to solve it?
- Who is held accountable when this happens?
- What should I have asked you that I missed?

## Questions to avoid

- “Would you use this product?” and “How much would you pay?” usually produce unreliable predictions.
- Ask one question at a time. Keep your preferred answer out of the question.

## Capture your notes within 10 minutes

| Question | Notes |
| --- | --- |
| When did it last happen? | |
| How do they solve it today? | |
| What has it cost in time or money? | |
| What were their exact words? | |
| Did the evidence support the assumption, contradict it or leave it unclear? | |

If five people in a row cannot recall the last time this happened, pause and rethink the problem.`
  },
  '线上故障前 30 分钟排查清单': {
    filename: 'incident-response.md',
    text: `# The first 30 minutes of a production incident

**Restore service first. Investigate the root cause once the incident is under control.**

## Minutes 0–5 · Confirm the incident and assign roles

- [ ] Acknowledge the alert in your on-call channel and record the start time.
- [ ] Identify the scope. Is everyone affected, or only a region, a feature or an internal system?
- [ ] Appoint one incident lead to make decisions and handle updates. Everyone else can focus on the investigation.
- [ ] Notify the owner immediately if payments or a critical workflow are affected.

## Minutes 5–15 · Check recent changes

- [ ] Check the past two hours for releases, configuration changes, data migrations or dependency upgrades.
- [ ] Compare error rate, latency and traffic charts to identify the first sign of trouble.
- [ ] Start with changes made in the ten minutes before the first anomaly.
- [ ] Check status pages and monitoring for databases, caches and third-party APIs.

## Minutes 15–25 · Limit the impact

- [ ] Suspect a release? Roll it back before trying a fix.
- [ ] Traffic spike? Rate-limit requests, scale up or disable optional features.
- [ ] One dependency down? Switch to a backup or return a safe default.
- [ ] Announce each action in the channel before you take it, then report the result.

## Minutes 25–30 · Keep everyone informed

- [ ] Have the incident lead share the impact, actions taken and time of the next update.
- [ ] Record the time and outcome of each action for the incident review.

## Avoid these mistakes

- Having several people change the same system at once.
- Editing production configuration without a rollback plan.
- Debating who is responsible while service is still down.`
  },
  '新手引导页走查模板': {
    filename: 'onboarding-checklist.md',
    text: `# New user onboarding checklist

Watch someone use the product for the first time. Let them find their own way and record what happens at each point.

## First impression · Five seconds after opening

| Check | Yes or no | Notes |
| --- | --- | --- |
| Can they explain what the product helps them do? | | |
| Does one button stand out? | | |
| Does that button use language they recognize? | | |

## First action · The first click

| Check | Yes or no | Notes |
| --- | --- | --- |
| Do they see an immediate result without refreshing? | | |
| Does the product ask only for information needed right now? | | |
| Can they skip the tutorial and find it later? | | |

## First obstacle

| Check | Yes or no | Notes |
| --- | --- | --- |
| Does the error message explain how to recover? | | |
| Can they go back without losing their work? | | |
| Does an empty page suggest a next step? | | |

## Common fixes

- **Long tutorial.** If it takes more than three screens, offer tips as each feature becomes relevant.
- **Empty page.** Show an example of what the finished result could look like.
- **Lengthy signup.** Let people start using the product and ask for details only as needed.

Address any “no” in these tables before polishing colors or icons.`
  },
  '社群冷启动：前 100 位成员怎么来': {
    filename: 'first-100-members.md',
    text: `# Find your first 100 community members

## Week 1 · Reach 10 members

- Personally invite people you know will take part in discussions. Send individual messages.
- Explain which problem the group solves and how often members can expect something useful.
- Share one helpful contribution each day, such as an answer or a short collection of resources.

## Weeks 2–3 · Reach 30 members

- Ask each of the first ten members to suggest a friend who cares about the topic.
- Set a regular schedule, such as a 30-minute Q&A every Wednesday evening. Announce it a day ahead.
- Collect the best questions and answers on one page for new members.

## Weeks 4–8 · Reach 100 members

- Invite two or three active members to take turns hosting regular events.
- At the end of relevant articles, videos or public answers, explain how to join and what members gain.
- Ask one simple question before admitting new members to filter out spammers.

## Daily checklist

- [ ] Did members talk to one another today without you prompting every reply?
- [ ] Did someone welcome each new member and invite them to speak within 24 hours?
- [ ] Does any spam or off-topic material need removing?

## Common traps

- Inviting hundreds of people at once can leave the group silent and vulnerable to spam.
- Posting only product updates leaves little room for members to build relationships.`
  },
  'B2B 首次拜访前的准备单': {
    filename: 'first-b2b-meeting.md',
    text: `# Your first B2B sales meeting

## The day before

- [ ] Review the past six months of company news, hiring, funding and product changes. Pick one relevant development.
- [ ] Identify who will attend and which of their responsibilities relates to your product.
- [ ] Write down three things you need to learn.
  1. How do they handle this today?
  2. Who feels the impact when it goes wrong?
  3. Who would decide on a change, and when?

## During the meeting

- Spend the first ten minutes asking questions and recording the prospect’s exact words.
- Show only the parts of your product that address a problem they mentioned.
- Before leaving, agree on one specific next step, an owner and a date.

## Within 24 hours

- [ ] Send a short recap of the issues raised and the next step both sides agreed to.
- [ ] Share a useful resource, even if it has no direct bearing on the sale.
- [ ] Record the decision-maker, budget and timeline in your customer notes. Mark uncertain details as unknown.

## Did the meeting move things forward?

A prospect who suggests a next step or introduces you to a relevant colleague is showing interest. If all you hear is “we’ll discuss it internally” without a date, hold off on a quote.`
  },
  '早期项目尽调访谈问题清单': {
    filename: 'startup-due-diligence.md',
    text: `# 15 questions for startup due diligence

> Use these questions to gather information. They do not constitute investment advice or replace formal due diligence.

## Team

1. How did the founders meet? What is the hardest problem you have solved together?
   - Listen for a specific event, a timeline and each person’s role.
2. If only one founder stayed, could the company keep running?
3. Who left the team over the past year, and why?
4. What important decision have you recently reconsidered?
5. Who is the most important hire for the next six months?

## Customers

6. How did your most recent paying customer find you?
   - Listen for a name or a clear description of the industry and company size, plus a specific sequence of events.
7. Has anyone paid full price?
8. What did customers say when they left?
9. What do customers use instead of your product?
10. Who signs off on the purchase at the customer’s company?

## Key assumptions

11. What three assumptions all need to hold for this company to succeed?
12. Which assumption would be cheapest to disprove? Have you tested it?
13. What result in the next three months would make you change direction?
14. What would you do if a competitor offered the same thing for free tomorrow?
15. By the time you spend this money, what do you hope to have proven?

## After the meeting

Classify each answer as supported by evidence, a claim alone or unanswered. Start the next meeting with the section that had the most unanswered questions.`
  },
  '向上汇报的一页纸结构': {
    filename: 'manager-update.md',
    text: `# A one-page update for your manager

## Structure

1. **Bottom line.** Give your assessment of the current situation in one sentence.
2. **Decisions needed.** List up to two decisions with options and your recommendation.
3. **Progress.** Give up to three updates backed by numbers or completed work.
4. **Risks.** Explain what could change the outcome and what you are doing about it.
5. **Next step.** Name the owner, action and deadline.

## Before sending

- Can your manager tell from the first line whether they need to be concerned?
- Remove any paragraph whose only purpose is to show how busy you have been.

## Example · A project delay

> **Bottom line.** We expect to launch one week late, on the 15th. Core features are unaffected.
>
> **Decision needed.** Can we launch without export? I recommend shipping it the following week.
>
> **Reason.** The third-party API review is taking five working days longer than expected.
>
> **Next step.** I’ll check the review status tomorrow and confirm the final date by Friday.

## Example · A staffing request

> **Bottom line.** We need one more tester for two weeks to protect release quality.
>
> **Decision needed.** Can we borrow someone from Team A or hire a contractor? I recommend Team A because it costs less.

## Example · A weekly update

> **Bottom line.** We’re on schedule this week. No action needed.
>
> **Progress.** We completed three customer pilots and reduced the open issue count from 12 to four.`
  },
  '一周家务分配表：每天十分钟': {
    filename: 'weekly-chore-chart.md',
    text: `# A weekly chore chart for 10 minutes a day

Pick one area a day and stop after ten minutes. Use the chart to share the work and keep weekends free.

| Day | Area | Ten-minute tasks | Owner |
| --- | --- | --- | --- |
| Monday | Kitchen | Wipe the stovetop, clean the sink, take out the trash | |
| Tuesday | Bathroom | Wipe the counter and mirror, scrub the toilet | |
| Wednesday | Living room | Put things away and vacuum | |
| Thursday | Bedroom | Change sheets every other week and put clothes away | |
| Friday | Fridge and pantry | Discard expired food and write a shopping list | |
| Saturday | Catch-up | Finish one missed task | |
| Sunday | Rest | No scheduled chores | |

## Sharing the work

- Give each person roughly the same number of days each week. Rotate areas once a month.
- Stop after ten minutes. Leave unfinished tasks for Saturday.
- Divide daily tasks such as dishes and trash separately. Whoever cooks gets a break from doing the dishes.

## When to adjust

- If someone is sick or working overtime, keep just the kitchen and bathroom tasks.
- If Saturday becomes a catch-up day two weeks in a row, split the busiest day’s tasks across two days.`
  }
}
