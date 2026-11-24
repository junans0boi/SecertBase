import 'package:flutter_test/flutter_test.dart';
import 'package:secret_base_app/core/socket_service.dart';

void main() {
  late SocketService socket;

  setUp(() {
    socket = SocketService();
    socket.yutActive = false;
    socket.unoActive = false;
    socket.gostopActive = false;
    socket.bombActive = false;
    socket.marbleActive = false;
  });

  Map<String, dynamic> yutState() => {'id': 'g1', 'phase': 'throwing'};

  test('이벤트가 복원 응답보다 먼저 와도 진행 중인 윷판이 유지된다', () {
    // 1) 이벤트 먼저(로비 재개 등)
    socket.restoreGamesForTest({'yut': yutState()});
    socket.unoActive = true;
    socket.gostopActive = true;
    expect(socket.yutActive, isTrue);
    // 2) 그 뒤 도착한 복원 응답엔 윷·원카드·고스톱이 없다.
    socket.restoreGamesForTest({});
    expect(socket.yutActive, isTrue);
    expect(socket.unoActive, isTrue);
    expect(socket.gostopActive, isTrue);
  });

  test('복원 응답이 이벤트보다 먼저 와도 이벤트로 활성화된다', () {
    // 1) 응답 먼저(윷 없음)
    socket.restoreGamesForTest({});
    expect(socket.yutActive, isFalse);
    // 2) 그 뒤 이벤트 도착
    socket.restoreGamesForTest({'yut': yutState()});
    expect(socket.yutActive, isTrue);
  });

  test('응답에 없는 폭탄·마블은 종료로 정리한다', () {
    socket.bombActive = true;
    socket.marbleActive = true;
    socket.restoreGamesForTest({});
    expect(socket.bombActive, isFalse);
    expect(socket.marbleActive, isFalse);
  });
}
