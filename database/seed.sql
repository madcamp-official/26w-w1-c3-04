-- TutorLog 예시 데이터: 확정 디자인에 나오는 가상 인물
INSERT INTO users(google_id,email,name,role) VALUES
('g1','jiwoo@example.com','한지우','teacher'),('g2','minsu@example.com','김민수','student'),
('g3','hyunjung@example.com','김현정','parent'),('g4','seoyeon@example.com','이서연','student'),
('g5','doyun@example.com','박도윤','student'),('g6','harin@example.com','최하린','student');
INSERT INTO parent_children(parent_id,student_id) VALUES (3,2);
INSERT INTO class_groups(teacher_id,name,subject,color) VALUES (1,'고2 수학','수학','#2563EB'),(1,'중3 영어','영어','#047857');
INSERT INTO group_members(group_id,user_id) VALUES (1,2),(1,3),(2,4),(2,5),(2,6);
INSERT INTO invite_codes(group_id,role,student_id,code) VALUES (1,'student',NULL,'MATH-7Q2K'),(1,'parent',2,'MATH-P4XD'),
(2,'student',NULL,'ENG-3M8T'),(2,'parent',4,'ENG-P6WA'),(2,'parent',5,'ENG-P2RK'),(2,'parent',6,'ENG-P9TC');
INSERT INTO group_times(group_id,weekday,start_time,end_time) VALUES (1,2,'17:00','18:30'),(1,4,'17:00','18:30'),(2,2,'19:00','20:30'),(2,5,'19:00','20:30');
INSERT INTO places(group_id,type,name,guide,online_url,is_default) VALUES
(1,'offline','한빛 스터디카페 2층','입구에서 왼쪽, 4인실',NULL,true),(1,'offline','시립도서관 3층',NULL,NULL,false),(2,'online','온라인 수업',NULL,'https://example.com/class',true);
INSERT INTO lessons(group_id,place_id,starts_at,ends_at,shared_note) VALUES
(1,1,'2027-01-12 17:00+09','2027-01-12 18:30+09','사인함수와 코사인함수의 그래프 그리기.'),
(1,1,'2027-01-14 17:00+09','2027-01-14 18:30+09',NULL),(2,3,'2027-01-12 19:00+09','2027-01-12 20:30+09','Unit 9 본문 해석.');
INSERT INTO lesson_private_memos(lesson_id,memo) VALUES (1,'부호 실수가 잦음.');
INSERT INTO change_requests(lesson_id,requester_id,old_starts_at,old_ends_at,old_place_id,new_starts_at,new_ends_at,new_place_id,reason) VALUES
(2,2,'2027-01-14 17:00+09','2027-01-14 18:30+09',1,'2027-01-15 17:00+09','2027-01-15 18:30+09',2,'학교 행사가 있어요.');
INSERT INTO homeworks(group_id,lesson_id,title,due_at) VALUES (1,1,'삼각함수 그래프 12문제','2027-01-14 17:00+09'),(2,3,'Unit 9 단어와 본문 해석','2027-01-15 18:00+09');
INSERT INTO submissions(homework_id,student_id,status,redo_note,submitted_at) VALUES
(1,2,'todo',NULL,NULL),(2,4,'confirmed',NULL,'2027-01-10 15:00+09'),(2,5,'redo','본문 3번째 문단 해석','2027-01-11 15:00+09'),(2,6,'submitted',NULL,'2027-01-12 15:20+09');
INSERT INTO files(submission_id,file_name,storage_path,size_bytes) VALUES (4,'숙제1.jpg','submissions/4/1.jpg',240000);
INSERT INTO units(group_id,title,position) SELECT 2,'Unit '||n,n FROM generate_series(1,12) n;
INSERT INTO unit_progress(unit_id,student_id,status,completed_at)
SELECT u.id,s.id,'done',now() FROM units u JOIN (VALUES (4,10),(5,8),(6,9)) s(id,n) ON u.position<=s.n;
INSERT INTO feedbacks(group_id,student_id,lesson_id,title,body) VALUES (1,2,1,'삼각함수 단원 시작','주기를 잘 이해했어요.');
INSERT INTO feedback_requests(group_id,parent_id,student_id) VALUES (1,3,2);
INSERT INTO notifications(user_id,type,title) VALUES (1,'feedback','김현정 학부모가 피드백을 요청했어요'),(1,'schedule','김민수 학생이 일정 변경을 요청했어요');
