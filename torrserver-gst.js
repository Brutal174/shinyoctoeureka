(function () {
    'use strict';

    var PLUGIN = 'torrserver_gst';
    if (window[PLUGIN + '_ready']) return;
    window[PLUGIN + '_ready'] = true;

    var active = null;

    function log() {
        var args = Array.prototype.slice.call(arguments);
        args.unshift('[TorrServer GST]');
        console.log.apply(console, args);
    }

    function setting(name, fallback) {
        var value = Lampa.Storage.field(PLUGIN + '_' + name);
        return value === undefined || value === null ? fallback : value;
    }

    function serverUrl() {
        return 'http://192.168.31.100:8091';
    }

    function getAudioList(data) {
        if (!data) return [];
        var list = [];

        if (Array.isArray(data.audio)) list = data.audio;
        else if (Array.isArray(data.audio_tracks)) list = data.audio_tracks;
        else if (Array.isArray(data.streams)) {
            list = data.streams.filter(function (item) {
                return item && (item.codec_type === 'audio' || item.type === 'audio');
            });
        } else if (Array.isArray(data.tracks)) {
            list = data.tracks.filter(function (item) {
                return item && (item.codec_type === 'audio' || item.type === 'audio' || item.kind === 'audio');
            });
        } else if (Array.isArray(data.Tracks)) {
            list = data.Tracks.filter(function (item) {
                return item && String(item.Type || '').toLowerCase() === 'audio';
            });
        }

        return list;
    }

    function trackTitle(track, index) {
        var tags = track.tags || {};
        return track.title || track.Title || tags.title || tags.handler_name ||
            track.label || ('Аудиодорожка ' + (index + 1));
    }

    function trackLanguage(track) {
        var tags = track.tags || {};
        return track.lang || track.language || track.Language || tags.language || '';
    }

    function cleanup() {
        if (!active) return;

        if (active.network) active.network.clear();
        var video = videoElement();
        if (active.onSwitchLoadedData) {
            Lampa.PlayerVideo.listener.remove('loadeddata', active.onSwitchLoadedData);
        }
        if (active.onReady) Lampa.Player.listener.remove('ready', active.onReady);
        if (active.onDestroy) Lampa.Player.listener.remove('destroy', active.onDestroy);
        if (active.onVideoError) Lampa.PlayerVideo.listener.remove('error', active.onVideoError);
        if (active.onVideoTracks) Lampa.PlayerVideo.listener.remove('tracks', active.onVideoTracks);
        if (active.onCanPlay) Lampa.PlayerVideo.listener.remove('canplay', active.onCanPlay);
        if (active.onVideoLoadedData) Lampa.PlayerVideo.listener.remove('loadeddata', active.onVideoLoadedData);

        active = null;
    }

    function videoElement() {
        try {
            return typeof Lampa.PlayerVideo.video === 'function'
                ? Lampa.PlayerVideo.video()
                : Lampa.PlayerVideo.video;
        } catch (e) {
            return null;
        }
    }

    function diagnoseAudioTracks() {
        var video = videoElement();
        var lampaTracks = null;
        var avplayTracks = null;
        var currentStreams = null;
        var avplayState = null;

        try {
            if (video) lampaTracks = video.audioTracks;
        } catch (e) {
            lampaTracks = 'ERROR: ' + String(e);
        }

        try {
            if (window.webapis && webapis.avplay) {
                avplayState = typeof webapis.avplay.getState === 'function'
                    ? webapis.avplay.getState() : 'getState недоступен';
                currentStreams = typeof webapis.avplay.getCurrentStreamInfo === 'function'
                    ? webapis.avplay.getCurrentStreamInfo() : 'getCurrentStreamInfo недоступен';
                avplayTracks = typeof webapis.avplay.getTotalTrackInfo === 'function'
                    ? webapis.avplay.getTotalTrackInfo() : 'getTotalTrackInfo недоступен';
            } else {
                avplayState = 'AVPlay API недоступен';
            }
        } catch (e) {
            avplayTracks = 'ERROR: ' + String(e);
        }

        log('Диагностика состояния Samsung AVPlay getState:', avplayState);
        log('Диагностика текущего потока Samsung AVPlay getCurrentStreamInfo:', currentStreams);
        log('Диагностика всех дорожек Samsung AVPlay getTotalTrackInfo:', avplayTracks);
        log('Диагностика аудиодорожек Lampa video.audioTracks:', lampaTracks);

        var summary = [];
        if (Array.isArray(currentStreams)) {
            currentStreams.forEach(function (track) {
                if (track && String(track.type || '').toLowerCase() === 'audio') {
                    summary.push('current audio#' + track.index +
                        (track.extra_info ? ' ' + track.extra_info : ''));
                }
            });
        }
        if (Array.isArray(avplayTracks)) {
            avplayTracks.forEach(function (track) {
                if (track && String(track.type || '').toLowerCase() === 'audio') {
                    summary.push('available audio#' + track.index +
                        (track.extra_info ? ' ' + track.extra_info : ''));
                }
            });
        }

        if (Lampa.Notice && Lampa.Notice.show) {
            Lampa.Notice.show('GST AVPlay [' + avplayState + ']: ' +
                (summary.length ? summary.join(' | ') : 'дорожки не получены; подробности в консоли'));
        }
    }

    function switchAudio(index) {
        if (!active || !active.ready || active.fallbackUsed) return;

        var video = videoElement();
        if (!video) {
            log('Видеоплеер пока недоступен');
            return;
        }

        var current = 0;
        try {
            current = video.currentTime || 0;
        } catch (e) {}

        var url = active.base + '/gst/' + encodeURIComponent(active.hash) +
            '/master.m3u8?index=' + encodeURIComponent(active.fileIndex) +
            '&audio=' + encodeURIComponent(index);

        if (active.onSwitchLoadedData) {
            Lampa.PlayerVideo.listener.remove('loadeddata', active.onSwitchLoadedData);
        }

        active.currentAudio = index;
        active.usingGst = true;
        active.switching = true;

        // PlayerVideo.url() создаёт новый video element. Поэтому слушаем
        // событие через общий listener Lampa, а не на старом HTMLVideoElement.
        active.onSwitchLoadedData = function () {
            if (!active || !active.switching) return;
            Lampa.PlayerVideo.listener.remove('loadeddata', active.onSwitchLoadedData);
            active.onSwitchLoadedData = null;

            var newVideo = videoElement();
            try {
                if (newVideo && current > 0 && isFinite(current)) {
                    newVideo.currentTime = current;
                }
            } catch (e) {}

            active.switching = false;
            log('Событие loadeddata получено после запроса аудиодорожки', index);
            log('Фактический URL после переключения:', newVideo && newVideo.src ? newVideo.src : '(src недоступен)');
            if (Lampa.Notice && Lampa.Notice.show) {
                Lampa.Notice.show('GST: поток дорожки ' + (index + 1) + ' загружен; проверяю AVPlay');
            }
            diagnoseAudioTracks();
        };

        Lampa.PlayerVideo.listener.follow('loadeddata', active.onSwitchLoadedData);

        try {
            log('Вызов Lampa.PlayerVideo.url для нового HLS:', url);
            Lampa.PlayerVideo.url(url);

            var afterUrlVideo = videoElement();
            var afterUrlSrc = '';
            var afterUrlReadyState = '';
            try {
                afterUrlSrc = afterUrlVideo && afterUrlVideo.src ? afterUrlVideo.src : '(src недоступен)';
                afterUrlReadyState = afterUrlVideo && typeof afterUrlVideo.readyState !== 'undefined'
                    ? afterUrlVideo.readyState : '(readyState недоступен)';
            } catch (inspectError) {
                afterUrlSrc = 'ошибка чтения video: ' + String(inspectError);
            }
            log('Сразу после PlayerVideo.url: video.src =', afterUrlSrc,
                '; readyState =', afterUrlReadyState);
            try {
                if (window.webapis && webapis.avplay && typeof webapis.avplay.getState === 'function') {
                    log('Состояние AVPlay сразу после PlayerVideo.url:', webapis.avplay.getState());
                }
            } catch (stateError) {
                log('Не удалось прочитать состояние AVPlay после url:', stateError);
            }
        } catch (e) {
            Lampa.PlayerVideo.listener.remove('loadeddata', active.onSwitchLoadedData);
            active.onSwitchLoadedData = null;
            active.switching = false;
            log('Исключение при Lampa.PlayerVideo.url:', e);
        }

        log('Переключение на аудиодорожку', index, url);
        if (Lampa.Notice && Lampa.Notice.show) {
            Lampa.Notice.show('GST: запрошена дорожка ' + (index + 1));
        }
    }

    function publishTracks(list) {
        if (!active || !list.length) return;

        var tracks = list.map(function (track, index) {
            var item = {
                id: index,
                index: index,
                title: trackTitle(track, index),
                label: trackTitle(track, index),
                lang: trackLanguage(track),
                language: trackLanguage(track),
                selected: false,
                ghost: true,
                // Lampa вызывает onSelect после выбора пункта меню.
                // Используем этот штатный callback для переключения HLS-потока.
                onSelect: function () {
                    if (active) {
                        log('Пользователь выбрал аудиодорожку GStreamer:', index);
                        switchAudio(index);
                    }
                }
            };

            Object.defineProperty(item, 'enabled', {
                configurable: true,
                get: function () {
                    return !!active && active.currentAudio === index;
                },
                set: function (value) {
                    // PlayerPanel устанавливает enabled=true для выбранной дорожки.
                    if (value && active) active.currentAudio = index;
                }
            });

            return item;
        });

        // Не сбрасываем currentAudio при повторной публикации списка:
        // Lampa повторно запрашивает дорожки после canplay и tracks.
        Lampa.PlayerPanel.setTracks(tracks);
        log('Найдено аудиодорожек:', tracks.length);
    }

    function probe() {
        if (!active) return;

        var url = active.base + '/gst/' + encodeURIComponent(active.hash) +
            '/probe?index=' + encodeURIComponent(active.fileIndex);

        active.network = new Lampa.Reguest();
        active.network.timeout(15000);
        active.network.silent(url, function (result) {
            if (!active) return;

            var list = getAudioList(result);
            if (!list.length) {
                log('В ответе probe не найден список аудиодорожек', result);
                return;
            }

            active.audioList = list;
            if (active.ready) publishTracks(list);
        }, function (xhr, status) {
            if (!active) return;
            log('Не удалось получить список дорожек:', active.network.errorDecode(xhr, status));
        });
    }

    function onPlayerStart(data) {
        cleanup();

        if (!setting('enabled', false)) return;
        if (!data || !data.torrent_hash) return;

        var base = serverUrl();
        if (!base) {
            log('Укажите адрес GStreamer TorrServer в настройках плагина');
            return;
        }

        var fileIndex = parseInt(data.id, 10);
        if (!isFinite(fileIndex) || fileIndex < 0) fileIndex = 0;

        active = {
            base: base,
            hash: String(data.torrent_hash),
            fileIndex: fileIndex,
            originalUrl: data.url || '',
            ready: false,
            currentAudio: -1,
            usingGst: false,
            switching: false,
            fallbackUsed: false,
            network: null
        };

        active.onReady = function () {
            if (!active) return;
            active.ready = true;
            if (active.audioList) publishTracks(active.audioList);
        };

        // AVPlay may not expose track information until the stream is prepared.
        active.onVideoLoadedData = function () {
            if (!active) return;
            Lampa.PlayerVideo.listener.remove('loadeddata', active.onVideoLoadedData);
            active.onVideoLoadedData = null;
            diagnoseAudioTracks();
        };

        active.onDestroy = cleanup;

        // Native player may rebuild its track list after the ready event.
        // Re-apply virtual tracks after its own track discovery/canplay events.
        active.onVideoTracks = function () {
            if (active && active.ready && active.audioList) publishTracks(active.audioList);
        };
        active.onCanPlay = function () {
            if (active && active.ready && active.audioList) publishTracks(active.audioList);
        };

        active.onVideoError = function (event) {
            if (!active || !active.usingGst || active.fallbackUsed || !active.originalUrl) return;

            active.fallbackUsed = true;
            active.usingGst = false;
            var video = videoElement();
            if (!video) return;

            log('СОБЫТИЕ ERROR от PlayerVideo при переключении GStreamer:', event);
            try {
                if (window.webapis && webapis.avplay && typeof webapis.avplay.getState === 'function') {
                    log('Состояние AVPlay в обработчике ERROR:', webapis.avplay.getState());
                }
            } catch (stateError) {
                log('Ошибка чтения состояния AVPlay в обработчике ERROR:', stateError);
            }
            if (Lampa.Notice && Lampa.Notice.show) {
                Lampa.Notice.show('GST: ошибка нового потока, возврат к исходному');
            }
            try {
                Lampa.PlayerVideo.url(active.originalUrl);
            } catch (e) {
                log('Не удалось восстановить исходный поток', e);
            }
        };

        Lampa.Player.listener.follow('ready', active.onReady);
        Lampa.Player.listener.follow('destroy', active.onDestroy);
        Lampa.PlayerVideo.listener.follow('error', active.onVideoError);
        Lampa.PlayerVideo.listener.follow('tracks', active.onVideoTracks);
        Lampa.PlayerVideo.listener.follow('canplay', active.onCanPlay);
        Lampa.PlayerVideo.listener.follow('loadeddata', active.onVideoLoadedData);

        probe();
        log('Торрент обнаружен:', active.hash, 'файл:', active.fileIndex);
        if (Lampa.Notice && typeof Lampa.Notice.show === 'function') {
            Lampa.Notice.show('GST диагностика: hash=' + active.hash + ' index=' + active.fileIndex);
        }
    }

    function init() {
        Lampa.SettingsApi.addComponent({
            component: PLUGIN,
            name: 'TorrServer GStreamer',
            icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v3H4zm0 6h16v3H4zm0 6h10v3H4z"/></svg>'
        });

        Lampa.SettingsApi.addParam({
            component: PLUGIN,
            param: { name: PLUGIN + '_enabled', type: 'trigger', default: false },
            field: {
                name: 'Включить обработку DTS → AAC',
                description: 'Плагин будет использовать GStreamer для воспроизведения торрентов.'
            }
        });

        // Временный диагностический тест: поле input отключено.

        Lampa.Player.listener.follow('start', onPlayerStart);
        log('Плагин загружен');
    }

    if (window.appready) init();
    else Lampa.Listener.follow('app', function (event) {
        if (event.type === 'ready') init();
    });
})();
